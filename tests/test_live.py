"""Opt in with pytest --live -s tests/test_live.py.

Select groups or cases with -k 'judge or customer_spending or paypal_count'.
"""

from decimal import Decimal
import re
import sys
from unittest.mock import patch

import pandas as pd
import pytest

import main
from assistant import config, prompts
from assistant.agents.generator import normalize_answer
from assistant.agents.judge import judge
from assistant.graph import build_graph
from assistant.llm import create_llm
from assistant.tools.rag_tool import retrieve
from assistant.tools.sql_tool import execute_sql, open_orders


@pytest.fixture(scope="module")
def budget(request):
    if not config.GROQ_API_KEY:
        pytest.skip("Missing GROQ_API_KEY. Live checks require a key and --live.")
    if not request.config.getoption("--live"):
        pytest.skip("Live provider checks disabled. Pass --live to spend quota.")
    limits = LiveBudget()
    yield limits
    print(f"Total successful calls: {limits.successes}, rate-limit retries: {limits.retries}")


@pytest.fixture(autouse=True)
def check_stopped(budget):
    if budget.stopped:
        pytest.skip(f"Not run: {budget.stopped}")


@pytest.fixture(scope="module")
def live(budget):
    return budget.guard(create_llm(on_request=budget.record))


class LiveBudget:
    """Bound successful requests and rate-limit waits independently for each test run."""

    def __init__(self):
        self.successes = 0
        self.retries = 0
        self.waited = 0.0
        self.stopped = None

    def guard(self, client):
        def complete(prompt, data, schema):
            try:
                if self.successes >= 60:
                    raise RuntimeError("Stopped at 60 successful provider calls.")
                return client(prompt, data, schema)
            except RuntimeError as error:
                self.stopped = str(error)
            pytest.fail(self.stopped, pytrace=False)

        return complete

    def record(self, event: str, delay: float):
        if event == "success":
            self.successes += 1
        elif event == "retry":
            if self.retries >= 60 or self.waited + delay > 900:
                raise RuntimeError("Stopped at the live rate-limit budget (60 retries or 900 seconds).")
            self.retries += 1
            self.waited += delay
            print(f"Rate limited, waiting {delay:g} seconds")
        else:
            return
        print(f"Successful calls: {self.successes}, rate-limit retries: {self.retries}")


@pytest.fixture(scope="module")
def ask(live):
    """Exercise the real CLI and retain the same graph result for assertions."""
    graph = build_graph(live)
    invoke = graph.invoke

    def run(question, intent):
        print(question)
        results = []

        def capture(inputs):
            results.append(invoke(inputs))
            return results[0]

        with patch.object(sys, "argv", ["main.py", "--trace", question]), \
             patch.object(main, "create_llm", return_value=live), \
             patch("assistant.graph.build_graph", return_value=graph), \
             patch.object(graph, "invoke", side_effect=capture):
            assert main.main() == 0
        result, = results
        assert result["intent"] == intent
        assert result["verified"] is (None if intent == "OUT_OF_SCOPE" else True)
        return result

    return run


@pytest.mark.parametrize("target", ["none", "answer", "retrieval", "sql"])
def test_judge(live, target):
    question = "What is the standard delivery fee below the free threshold?"
    if target == "sql":
        question = "Count cancelled orders."
        with open_orders() as db:
            evidence = execute_sql(db, "SELECT count(*) FROM orders WHERE order_status = 'Returned'")
        answer = f"There are {evidence['rows'][0][0]} cancelled orders."
    elif target == "retrieval":
        evidence = retrieve("Dumbbell Set weight", 1)
        answer = "The documents do not say."
    else:
        evidence = retrieve("Standard Delivery costs 5.99 USD", 1)
        assert "5.99" in evidence[0]["text"]
        fee = "5.99" if target == "none" else "93.00"
        answer = f"Standard delivery costs USD {fee} ({evidence[0]['document']}, page {evidence[0]['page']})."
    result = judge(live, dict(question=question, answer=answer, evidence=evidence, attempt=1,
                              intent="SQL" if target == "sql" else "RAG"))
    print(answer, result)
    assert result.retry_target == target
    assert (result.decision == "Approved") == (target == "none")


def test_judge_unrequested_filter(live):
    """Matching a narrower result cannot justify an unrequested restriction."""
    with open_orders() as db:
        evidence = execute_sql(db, """
            SELECT sum(quantity * unit_price) FROM orders
            WHERE order_status = 'Completed'
        """)
    assert evidence["error"] is None
    answer = f"Total spending was USD {evidence['rows'][0][0]:,.2f}."
    result = judge(live, dict(question="How much did customers spend in total?", answer=answer,
                              evidence=evidence, attempt=1, intent="SQL"))
    print(answer, result)
    assert not result.evidence_sufficient
    assert result.decision == "Rejected" and result.retry_target == "sql"


@pytest.mark.parametrize("question", [
    "Who won the last World Cup?", "Write me a poem about the sea.",
    "What is the weather in Cairo today?", "How many employees does NovaCart have?",
], ids=["world_cup", "poem", "weather", "employees"])
def test_decline(ask, question):
    assert ask(question, "OUT_OF_SCOPE")["final_answer"] == prompts.DECLINE


@pytest.mark.parametrize("question,patterns,doc,page", [
    ("How many days do I have to return a laptop?", [r"14[ -]days?", "deliver"], "03", 1),
    ("How much does express delivery cost, and how long does it take?",
     [r"14\.99", r"1\s*(?:-|–|to)\s*2 business days"], "02", 1),
    ("Can I cancel an order that has already shipped?",
     [r"\b(no|cannot|can't|can’t|not|unable)\b", "shipp"], "03", 1),
    ("What warranty comes with the Laptop Pro 14?", [r"24[ -]months?|2[ -]years?"], "01", 4),
    ("Can I return an opened skincare set?",
     [r"non.returnable|no\b|cannot|not|unless|only", r"faulty|defect"], "03", 2),
], ids=["laptop_return", "express_delivery", "cancel_shipped", "warranty", "skincare"])
def test_rag(ask, question, patterns, doc, page):
    state = ask(question, "RAG")
    answer = normalize_answer(state["final_answer"]).lower()
    assert all(re.search(pattern, answer) for pattern in patterns)
    assert any(hit["document"].startswith(doc) and hit["page"] == page
               and hit["document"] in answer for hit in state["evidence"])
    assert re.search(rf"\bp(?:age)?\.?\s*{page}\b", answer)


@pytest.fixture(scope="module")
def expected():
    orders = pd.read_csv(config.ORDERS_CSV, parse_dates=["order_date"])
    orders["amount"] = orders.quantity * orders.unit_price
    done = orders[orders.order_status == "Completed"]
    products = orders.groupby("product").quantity.sum().nlargest(1)
    customers = orders.groupby("customer_id").amount.sum().nlargest(5)
    march = orders[(orders.category == "Electronics") & (orders.payment_method == "PayPal")
                   & (orders.order_date.dt.month == 3)]
    return [
        {"total": done.amount.sum()},
        products.to_dict(),
        orders.order_status.value_counts().to_dict(),
        customers.to_dict(),
        {"total": len(march)},
        done.groupby(done.order_date.dt.month).amount.sum().to_dict(),
    ]


@pytest.mark.parametrize("number,question", list(enumerate([
    "What is the total revenue from completed orders?",
    "Which product has the highest sales quantity?",
    "How many orders are there for each order status?",
    "Which customers have the highest total spending?",
    "How many Electronics orders were paid with PayPal in March 2025?",
    "What was the monthly revenue from completed orders in 2025?",
])), ids=["completed_revenue", "sales_quantity", "status_counts", "customer_spending",
          "paypal_count", "monthly_revenue"])
def test_sql(ask, expected, number, question):
    state = ask(question, "SQL")
    rows = state["evidence"]["rows"]
    print(state["sql"], rows)
    target = expected[number]
    assert len(rows) == state["evidence"]["row_count"] == len(target)
    answer = normalize_answer(state["final_answer"])
    if number in (1, 2, 4):
        assert not re.search(r"\bUSD\b|\$", answer, re.IGNORECASE)
    # Strip only thousands separators, preserving spaces between unrelated values.
    answer = re.sub(r"(?<=\d)[, ](?=\d{3}\b)", "", answer)
    for key, value in target.items():
        if number == 5:
            matching = [row for row in rows if month(row[0]) == key]
        else:
            matching = [row for row in rows if key == "total" or key in row]
            if key != "total":
                assert key in answer
        assert len(matching) == 1
        assert any(isinstance(cell, (int, float, Decimal)) and float(cell) == pytest.approx(value, abs=0.005)
                   for cell in matching[0])
        assert re.search(rf"(?<![\d.]){int(value)}(?:\.00)?(?!\d|\.\d)", answer)


def month(value):
    if str(value).isdigit():
        return int(value)
    return pd.Timestamp(str(value)).month

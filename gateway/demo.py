"""Scripted completions for the demo server only."""

import json
from time import sleep

from assistant import prompts
from assistant.llm import LLM
from assistant.state import IntentResult, JudgeVerdict

STEP_SECONDS = 0.9
RETURN_QUESTION = "How many days after delivery can I return an unused item in its original packaging?"
BROAD_QUESTION = "What is the general return window at NovaCart?"
COUNT = "SELECT count(*) AS order_count FROM orders"


def scenario_name(question: str) -> str:
    return question.strip().lower().removeprefix("demo: ").rstrip(".?!")


def graph_question(question: str) -> str:
    name = scenario_name(question)
    if name == "search retry":
        return BROAD_QUESTION
    if name in ("rag", "long"):
        return RETURN_QUESTION
    if name in ("sql", "retry", "sql retry", "sql error", "wait", "unverified"):
        return "How many orders did NovaCart receive in 2025?"
    if name == "table":
        return "Show all orders with every column, sorted by order ID."
    return question


def pause() -> None:
    sleep(STEP_SECONDS)


def query(name: str, data: dict) -> str:
    if name == "table":
        return "SELECT * FROM orders ORDER BY order_id"
    if "previous" not in data:
        if name == "sql retry":
            return COUNT + " WHERE order_status = 'Completed'"
        if name == "sql error":
            return "SELECT count(purchase_id) AS order_count FROM orders"
    return COUNT


def passage_answer(name: str, hits: list) -> str:
    hit = next((item for item in hits if "Category Return Window" in item["text"]), None)
    if not hit:
        if name == "search retry":
            return "I found the return instructions, but I couldn't confirm the general deadline."
        hit = hits[0]
        return f"{hit['text']} ({hit['document']}, p. {hit['page']})"
    citation = f"({hit['document']}, p. {hit['page']})"
    if name != "long":
        return f"Most items have a 30-day return window from delivery. Electronics have 14 days. {citation}"
    return f"""## NovaCart return windows

Count from **the day your order arrives**. Electronics have a shorter window than the other categories.

| Category | Return window | What to include |
| --- | --- | --- |
| Electronics | 14 days | Original box and all accessories |
| Home & Kitchen | 30 days | Original box, manuals and parts |
| Fashion | 30 days | Original box or bag and attached tags |
| Beauty | 30 days | Unopened product with the seal intact |
| Sports | 30 days | Original box and all components |

## Before you pack

- Keep the item unused, unwashed and in the condition you received it.
- Include the original packaging, tags, manuals, cables, chargers and accessories.
- For clothing, leave the tags attached and keep the item unworn.
- For beauty products, keep the seal intact. Opened items are excluded from standard returns.

### Returning electronics

**Sign out of your accounts**, remove passcodes and reset the device before packing it.
This applies to devices such as the Laptop Pro 14 and Smartwatch S2.

{citation}"""


def review(name: str, data: dict) -> str:
    evidence = data["evidence"]
    attempt = data["attempt"]
    target, feedback, suggestion, score = "none", "", "", 10
    if isinstance(evidence, list):
        summary = "The return policy lists the deadlines and packaging rules by category."
        if name == "search retry" and attempt == 1:
            summary = "The passages explain how to send items back but omit the general deadline."
            target, score = "retrieval", 3
            feedback = "The answer still needs the number of days customers have after delivery."
            suggestion = "Search for return windows by category and original packaging."
    elif evidence["error"]:
        summary = "The query failed because the orders table has no purchase_id column."
        target, score = "sql", 1
        feedback = "The failed query returned no count."
        suggestion = "Count all rows with count(*) instead of counting purchase_id."
    elif name == "table":
        summary = f"The query returns all nine columns and shows 50 of {evidence['row_count']:,} orders."
    elif name == "sql retry" and attempt == 1:
        summary = "The query counts completed orders only. Other statuses are missing."
        target, score = "sql", 3
        feedback = "The question asks for every order in 2025, regardless of status."
        suggestion = "Remove the order_status filter and count all rows."
    else:
        count = evidence["rows"][0][0]
        summary = f"The query counts all {count:,} orders in 2025 across every status."
        if name == "unverified" or (name == "retry" and attempt == 1):
            target, score = "answer", [4, 6, 5][attempt - 1]
            feedback = [
                "The answer confirms there were orders but gives no count.",
                "The answer gives a lower bound instead of the exact count.",
                "The estimate still omits the exact total and the year.",
            ][attempt - 1]
            suggestion = f"State that NovaCart received {count:,} orders in 2025."
    sufficient = target in ("answer", "none")
    return JudgeVerdict(
        evidence_review=summary, evidence_sufficient=sufficient,
        relevance=10 if sufficient else score, correctness=10 if sufficient else score,
        completeness=score, evidence_support=10 if sufficient else score, score=score,
        decision="Approved" if target == "none" else "Rejected",
        feedback=feedback, suggestions=[suggestion] if suggestion else [], retry_target=target,
    ).model_dump_json()


def scripted(question: str, on_request) -> LLM:
    name = scenario_name(question)
    sql = name in ("sql", "sql retry", "sql error", "table", "retry", "unverified", "wait") or "order" in name
    decline = name in ("out", "out of scope") or "weather" in name or "stock price" in name
    drafts = 0

    def complete(prompt, data, schema=None):
        nonlocal drafts
        if schema is IntentResult:
            if name == "error":
                raise RuntimeError("Daily request limit reached. Try later.")
            if name == "error provider":
                raise RuntimeError("Groq request failed.")
            if name == "error not ready":
                raise FileNotFoundError("Missing retrieval index.")
            if name == "wait":
                on_request("retry", 3)
                sleep(3)
            intent = "OUT_OF_SCOPE" if decline else "SQL" if sql else "RAG"
            return json.dumps(dict(intent=intent, reason="Demo scenario"))
        if prompt == prompts.REWRITE:
            return RETURN_QUESTION
        if prompt == prompts.SQL:
            return query(name, data)
        if schema is JudgeVerdict:
            return review(name, data)
        drafts += 1
        evidence = data["evidence"]
        if name == "unverified":
            return [
                "NovaCart received orders.",
                "NovaCart received more than 1,000 orders in 2025.",
                "NovaCart received over a thousand orders.",
            ][drafts - 1]
        if name == "retry" and drafts == 1:
            return "NovaCart received orders in 2025."
        if name == "table":
            return f"Showing {len(evidence['rows'])} of {evidence['row_count']:,} orders, sorted by order ID."
        if name == "sql retry" and drafts == 1:
            return f"NovaCart had {evidence['rows'][0][0]:,} completed orders in 2025."
        if sql:
            return f"NovaCart received {evidence['rows'][0][0]:,} orders in 2025."
        return passage_answer(name, evidence)

    return complete

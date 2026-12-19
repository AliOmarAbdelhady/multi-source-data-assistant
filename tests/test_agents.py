import json

import pytest

from assistant import prompts
from assistant.agents.generator import generate
from assistant.agents.intent import classify
from assistant.state import IntentResult


@pytest.mark.parametrize("intent", ["RAG", "SQL", "OUT_OF_SCOPE"])
def test_classification(fake, intent):
    llm = fake("invalid", json.dumps({"intent": intent, "reason": "source coverage"}))
    assert classify(llm, "Store question").intent == intent
    assert llm.call_args_list[0].args == (prompts.INTENT, {"question": "Store question"}, IntentResult)
    assert "parse_feedback" in llm.call_args.args[1]


def test_no_guessed_intent(fake):
    llm = fake("{}", '{"intent":"OTHER","reason":"unknown"}')
    with pytest.raises(RuntimeError, match="classification"):
        classify(llm, "Store question")
    assert llm.call_count == 2


@pytest.mark.parametrize("evidence", [
    [{"document": "policy.pdf", "page": 1, "text": "Free delivery", "score": 0.9}],
    {"sql": "SELECT 2", "columns": ["count"], "rows": [(2,)], "row_count": 1, "error": None},
])
def test_generator(fake, evidence):
    llm = fake("grounded reply")
    state = {"question": "Store question", "evidence": evidence}
    assert generate(llm, state) == "grounded reply"
    llm.assert_called_once_with(prompts.GENERATE, state, None)
    assert "filename and page" in prompts.GENERATE


def test_estimated_prompt_budget():
    """Stress the Judge with full evidence and reserve three characters per token."""
    from assistant import config
    from assistant.llm import response_format
    from assistant.state import JudgeVerdict
    from assistant.tools.sql_tool import execute_sql, open_orders

    with open_orders() as db:
        orders = execute_sql(db, "SELECT * FROM orders ORDER BY length(product) DESC")
    chunks = [{"document": "03_returns_refunds_support.pdf", "page": 2,
               "text": "Policy. " * (config.CHUNK_SIZE // 8), "score": 0.1234567890123456}
              for _ in range(config.TOP_K_STEPS[-1])]
    for name, evidence in [("RAG", chunks), ("SQL", orders)]:
        data = dict(question="q" * 250, answer="a" * 2000, evidence=evidence, attempt=3)
        chars = len(prompts.JUDGE) + len(json.dumps(data, default=str, separators=(",", ":")))
        chars += len(json.dumps(response_format(JudgeVerdict)))
        estimate = chars // 3 + 100 + config.MAX_COMPLETION_TOKENS
        print(name, estimate, "estimated tokens including completion")
        assert estimate < 6500


def test_unicode_answer(fake):
    from assistant.agents.generator import normalize_answer

    raw = ("14\u202fdays from delivery 【03_returns_refunds_support.pdf, page 1】\n"
           "24\u202fmonths, 1\u20112 business days, USD 240\u202f003.00")
    plain = ("14 days from delivery 【03_returns_refunds_support.pdf, page 1】\n"
             "24 months, 1-2 business days, USD 240 003.00")
    assert normalize_answer(raw) == plain
    assert normalize_answer(plain) == plain
    assert generate(fake(raw), {"question": "Store question", "evidence": []}) == plain


def test_live_patterns_with_unicode():
    from tests import test_live

    answer = "14\u202fdays from delivery 【03_returns_refunds_support.pdf, page 1】"
    result = {"final_answer": answer, "evidence": [{"document": "03_returns_refunds_support.pdf", "page": 1}]}
    test_live.test_rag(lambda *_: result, "Returns", [r"14[ -]days?", "deliver"], "03", 1)
    result = {"final_answer": "USD 240\u202f003.00", "sql": "offline",
              "evidence": {"rows": [(240003,)], "row_count": 1}}
    test_live.test_sql(lambda *_: result, [{"total": 240003}], 0, "Revenue")
    with pytest.raises(AssertionError):
        test_live.test_sql(lambda *_: result, [{"total": 240004}], 0, "Revenue")

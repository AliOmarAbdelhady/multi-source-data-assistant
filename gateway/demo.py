"""Scripted completions for the demo server only."""

import json
from time import sleep

from assistant import prompts
from assistant.llm import LLM
from assistant.state import IntentResult, JudgeVerdict


RETURN_QUESTION = "How many days after delivery can I return an unused item in its original packaging?"


def scripted(question: str, on_request) -> LLM:
    text = question.strip().lower()
    scenario = text.removeprefix("demo: ").rstrip(".?!")
    sql = scenario in ("sql", "retry", "unverified", "wait") or "order" in text
    decline = scenario in ("out", "out of scope") or "weather" in text or "stock price" in text

    drafts = 0

    def complete(prompt, data, schema=None):
        nonlocal drafts
        sleep(0.45)
        if schema is IntentResult:
            if scenario == "error":
                raise RuntimeError("Daily request limit reached. Try later.")
            if scenario == "wait":
                on_request("retry", 3)
                sleep(3)
            intent = "OUT_OF_SCOPE" if decline else "SQL" if sql else "RAG"
            return json.dumps(dict(intent=intent, reason="Demo scenario"))
        if prompt == prompts.SQL:
            return "SELECT count(*) AS order_count FROM orders"
        if schema is JudgeVerdict:
            reject = scenario == "unverified" or (scenario == "retry" and data["attempt"] == 1)
            score = [4, 6, 5][data["attempt"] - 1] if reject else 10
            return JudgeVerdict(
                evidence_review="The order count is available." if sql else "The passage covers the policy.",
                evidence_sufficient=True, relevance=10, correctness=10, completeness=score,
                evidence_support=10, score=score, decision="Rejected" if reject else "Approved",
                feedback="Include the exact number of orders in 2025." if reject else "",
                suggestions=["Use the count from the orders table."] if reject else [],
                retry_target="answer" if reject else "none",
            ).model_dump_json()
        drafts += 1
        if scenario == "unverified":
            return [
                "NovaCart received orders.",
                "NovaCart received more than 1,000 orders in 2025.",
                "NovaCart received over a thousand orders.",
            ][drafts - 1]
        if scenario == "retry" and drafts == 1:
            return "NovaCart received orders in 2025."
        if sql:
            return f"NovaCart received {data['evidence']['rows'][0][0]:,} orders in 2025."
        hits = data["evidence"]
        hit = next((item for item in hits if "30 days" in item["text"]), hits[0])
        citation = f"({hit['document']}, p. {hit['page']})"
        if "30 days" in hit["text"] and "14 days" in hit["text"]:
            return f"Most items have a 30-day return window from delivery. Electronics have 14 days. {citation}"
        return f"{hit['text']} {citation}"

    return complete

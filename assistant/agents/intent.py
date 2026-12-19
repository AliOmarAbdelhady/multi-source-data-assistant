"""Route the primary request to one source or decline it."""

from assistant import prompts
from assistant.llm import LLM, structured
from assistant.state import IntentResult


def classify(llm: LLM, question: str) -> IntentResult:
    result = structured(llm, prompts.INTENT, {"question": question}, IntentResult)
    if result is None:
        raise RuntimeError("Could not parse the intent classification. Please try again.")
    return result

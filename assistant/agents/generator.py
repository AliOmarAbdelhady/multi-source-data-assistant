"""Generate an evidence-grounded answer or return the fixed SQL failure."""

import re

from assistant import prompts
from assistant.llm import LLM
from assistant.state import State


def normalize_answer(text: str) -> str:
    """Use ordinary spaces and hyphens while preserving line breaks and content."""
    text = re.sub(r"[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]", " ", text)
    return text.replace("\u2010", "-").replace("\u2011", "-")


def generate(llm: LLM, state: State) -> str:
    evidence = state["evidence"]
    if isinstance(evidence, dict) and evidence["error"]:
        return prompts.SQL_FAILURE
    data = {"question": state["question"], "evidence": evidence}
    if verdict := state.get("verdict"):
        data.update(previous_answer=state["answer"], feedback=verdict.feedback,
                    suggestions=verdict.suggestions)
    return normalize_answer(llm(prompts.GENERATE, data, None))

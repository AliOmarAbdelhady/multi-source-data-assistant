"""Shared graph state and strict provider response models."""

from typing import Annotated, Literal, TypedDict

from pydantic import BaseModel, ConfigDict, Field

from assistant.tools.rag_tool import SearchResult
from assistant.tools.sql_tool import SQLResult

Intent = Literal["RAG", "SQL", "OUT_OF_SCOPE"]
Evidence = list[SearchResult] | SQLResult
Score = Annotated[int, Field(ge=1, le=10)]


class StrictOutput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class IntentResult(StrictOutput):
    intent: Intent
    reason: str


class JudgeVerdict(StrictOutput):
    evidence_review: str
    evidence_sufficient: bool
    relevance: Score
    correctness: Score
    completeness: Score
    evidence_support: Score
    score: Score
    decision: Literal["Approved", "Rejected"]
    feedback: str
    suggestions: list[str]
    retry_target: Literal["retrieval", "sql", "answer", "none"]


class Attempt(TypedDict):
    search_query: str | None
    answer: str
    evidence: Evidence
    sql: str | None
    verdict: JudgeVerdict


class State(TypedDict, total=False):
    question: str
    intent: Intent
    search_query: str
    top_k: int
    sql: str | None
    evidence: Evidence
    answer: str
    attempt: int
    verdict: JudgeVerdict
    history: list[Attempt]
    final_answer: str
    verified: bool | None

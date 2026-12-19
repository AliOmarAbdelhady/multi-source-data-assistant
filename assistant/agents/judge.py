"""Independent review with deterministic acceptance and retry rules."""

from assistant import config, prompts
from assistant.llm import LLM, structured
from assistant.state import JudgeVerdict, State


def judge(llm: LLM, state: State) -> JudgeVerdict:
    data = {key: state[key] for key in ("question", "evidence", "answer", "attempt")}
    verdict = structured(llm, prompts.JUDGE, data, JudgeVerdict)
    evidence = state["evidence"]
    error = evidence["error"] if isinstance(evidence, dict) else None
    if verdict is None:
        return JudgeVerdict(
            evidence_review='No readable evidence review was returned.',
            evidence_sufficient=False, relevance=1, correctness=1, completeness=1,
            evidence_support=1, score=1, decision="Rejected",
            feedback=f"Correct the SQL error: {error}" if error else "The Judge response was unreadable.",
            suggestions=["Check the answer against the evidence."], retry_target="sql" if error else "answer",
        )

    tool = "retrieval" if state["intent"] == "RAG" else "sql"
    sufficient = verdict.evidence_sufficient and not error
    can_approve = sufficient or (tool == "retrieval" and state["attempt"] > 1)
    if can_approve and verdict.decision == "Approved" and verdict.score >= config.APPROVAL_THRESHOLD:
        return verdict.model_copy(update={"retry_target": "none"})

    target = tool if not sufficient or verdict.retry_target == tool else "answer"
    changes = {"decision": "Rejected", "retry_target": target}
    if verdict.decision == "Approved":
        correction = {
            "retrieval": "Find passages with the missing facts for the original question. Refine the search terms.",
            "sql": "Correct the query to match the requested filters, columns, grouping and calculation.",
            "answer": "Revise the answer to cover the request and support each claim with evidence.",
        }[target]
        changes.update(score=min(verdict.score, config.APPROVAL_THRESHOLD - 1),
                       feedback=correction, suggestions=[correction])
    if error:
        changes.update(score=1, evidence_sufficient=False)
        changes["feedback"] = f"Correct the SQL error: {error}. {changes.get('feedback', verdict.feedback)}"
    return verdict.model_copy(update=changes)

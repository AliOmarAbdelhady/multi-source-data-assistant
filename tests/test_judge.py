import pytest

from assistant import prompts
from assistant.agents.judge import judge
from assistant.llm import response_format
from assistant.state import IntentResult, JudgeVerdict


@pytest.mark.parametrize("model", [IntentResult, JudgeVerdict])
def test_strict_fields(model):
    schema = response_format(model)["json_schema"]["schema"]
    assert not schema["additionalProperties"]
    assert set(schema["required"]) == set(schema["properties"])
    for field in schema["properties"].values():
        assert set(field) <= {"type", "enum", "items"}


@pytest.mark.parametrize("intent,decision,score,target,expected", [
    ("RAG", "Approved", 7, "answer", "none"),
    ("RAG", "Approved", 6, "none", "answer"),
    ("RAG", "Rejected", 9, "none", "answer"),
    ("RAG", "Rejected", 9, "sql", "answer"),
    ("SQL", "Rejected", 4, "retrieval", "answer"),
    ("SQL", "Rejected", 4, "sql", "sql"),
    ("RAG", "Rejected", 3, "retrieval", "retrieval"),
])
def test_decision(fake, verdict, intent, decision, score, target, expected):
    llm = fake(verdict(target, score, decision))
    data = dict(question="Store question", evidence=[], answer="reply", attempt=1)
    result = judge(llm, dict(data, intent=intent))
    llm.assert_called_once_with(prompts.JUDGE, data, JudgeVerdict)
    assert result.retry_target == expected
    assert (result.decision == "Approved") == (expected == "none")


@pytest.mark.parametrize("error", [None, "bad column"])
def test_unreadable(fake, verdict, error):
    llm = fake(verdict(score=11), verdict(score=0))
    result = judge(llm, dict(question="q", evidence={"error": error}, answer="a", attempt=1, intent="SQL"))
    assert result.decision == "Rejected" and result.score == 1
    assert result.retry_target == ("sql" if error else "answer")
    assert llm.call_count == 2 and "parse_feedback" in llm.call_args.args[1]


def test_sql_error_overrides_approval(fake, verdict):
    state = dict(question="q", evidence={"error": "invalid SQL"}, answer="a", attempt=1, intent="SQL")
    result = judge(fake(verdict()), state)
    assert result.decision == "Rejected" and result.retry_target == "sql"


@pytest.mark.parametrize("intent,attempt,decision,score,expected", [
    ("SQL", 1, "Approved", 10, "sql"),
    ("SQL", 2, "Rejected", 5, "sql"),
    ("SQL", 3, "Approved", 9, "sql"),
    ("RAG", 1, "Approved", 8, "retrieval"),
    ("RAG", 1, "Rejected", 4, "retrieval"),
    ("RAG", 2, "Approved", 7, "none"),
    ("RAG", 2, "Rejected", 6, "retrieval"),
    ("RAG", 3, "Approved", 6, "retrieval"),
])
def test_insufficient_evidence(fake, verdict, intent, attempt, decision, score, expected):
    feedback = "Excellent answer" if decision == "Approved" else "Missing the requested facts"
    llm = fake(verdict("answer", score, decision, sufficient=False, feedback=feedback))
    state = dict(question="Store question", evidence=[] if intent == "RAG" else {"error": None},
                 answer="I could not find that information.", intent=intent, attempt=attempt)
    result = judge(llm, state)
    assert not result.evidence_sufficient and result.retry_target == expected
    assert (result.decision == "Approved") == (expected == "none")
    if decision == "Approved" and expected != "none":
        assert result.score < 7 and result.feedback and feedback not in result.feedback
        assert result.suggestions and feedback not in result.suggestions
    else:
        assert result.feedback == feedback


def test_empty_correct_query(fake, verdict):
    evidence = dict(sql="SELECT * FROM orders WHERE false", rows=[], row_count=0, error=None)
    state = dict(question="Store question", evidence=evidence, intent="SQL", answer="No matches.", attempt=1)
    result = judge(fake(verdict()), state)
    assert result.evidence_sufficient and result.decision == "Approved"


def test_low_score_approval_gets_correction(fake, verdict):
    state = dict(question="Store question", evidence=[], intent="RAG", answer="Incomplete", attempt=1)
    result = judge(fake(verdict(score=6, feedback="Excellent answer")), state)
    assert result.retry_target == "answer" and result.score == 6
    assert "Revise" in result.feedback and "Excellent" not in result.feedback


def test_sufficiency_is_required_and_boolean():
    schema = response_format(JudgeVerdict)["json_schema"]["schema"]
    assert "evidence_sufficient" in schema["required"]
    assert schema["properties"]["evidence_sufficient"] == {"type": "boolean"}

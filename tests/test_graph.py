import json
from unittest.mock import Mock, call

import pytest

from assistant import prompts
from assistant.graph import build_graph
from assistant.tools import rag_tool, sql_tool

QUESTION = "NovaCart question"


def route(intent):
    return json.dumps({"intent": intent, "reason": "source coverage"})


@pytest.fixture
def search(monkeypatch):
    mock = Mock(side_effect=lambda query, k: [{"text": query, "page": k}])
    monkeypatch.setattr(rag_tool, "retrieve", mock)
    return mock


def run(llm):
    state = build_graph(llm).invoke({"question": QUESTION})
    assert llm.call_args_list[0].args[1] == {"question": QUESTION}
    reviews = [c.args[1] for c in llm.call_args_list if c.args[0] == prompts.JUDGE]
    assert len(reviews) == state["attempt"] == len(state["history"])
    for number, (review, entry) in enumerate(zip(reviews, state["history"]), 1):
        assert review == dict(question=QUESTION, evidence=entry["evidence"],
                              answer=entry["answer"], attempt=number)
    return state


def test_first_approval(fake, verdict, search):
    llm = fake(route("RAG"), "first", verdict())
    state = run(llm)
    assert state["verified"] and state["final_answer"] == "first" and state["attempt"] == 1
    assert llm.call_args_list[1].args[1]["evidence"] == state["evidence"]
    search.assert_called_once_with(QUESTION, 4)


def test_retrieve_again(fake, verdict, search):
    llm = fake(route("RAG"), "old", verdict("retrieval"), "new query", "updated", verdict())
    state = run(llm)
    assert state["verified"] and state["attempt"] == 2
    assert search.call_args_list == [call(QUESTION, 4), call("new query", 6)]
    assert llm.call_args_list[3].args == (prompts.REWRITE, dict(
        question=QUESTION, previous_query=QUESTION, feedback="check the date"), None)
    assert llm.call_args_list[4].args[1]["evidence"] == [{"text": "new query", "page": 6}]


@pytest.mark.parametrize("bad", [False, True])
def test_sql_retry(fake, verdict, search, bad):
    previous = "SELECT missing FROM orders" if bad else "SELECT 1"
    first = [] if bad else ["old"]
    llm = fake(route("SQL"), previous, *first, verdict() if bad else verdict("sql"),
               "SELECT 2", "new", verdict())
    state = run(llm)
    assert state["verified"] and state["attempt"] == 2
    original = state["history"][0]
    retry = llm.call_args_list[-3].args[1]
    assert retry["previous"] == original["evidence"] and retry["previous"]["sql"] == previous
    assert retry["feedback"] == original["verdict"].feedback
    if bad:
        assert "Correct the SQL error" in retry["feedback"]
        assert "check the date" not in retry["feedback"]
        assert original["answer"] == prompts.SQL_FAILURE and retry["previous"]["error"]
        assert llm.call_args_list[2].args[0] == prompts.JUDGE
    else:
        assert "check the date" in retry["feedback"]
        assert retry["previous"]["rows"] == [(1,)]
    assert llm.call_args_list[-2].args[1]["evidence"]["rows"] == [(2,)]
    search.assert_not_called()


def test_answer_again(fake, verdict, search):
    llm = fake(route("RAG"), "old", verdict("answer"), "new", verdict())
    state = run(llm)
    search.assert_called_once()
    assert state["verified"] and state["final_answer"] == "new"
    assert llm.call_args_list[3].args[1] == dict(
        question=QUESTION, evidence=state["evidence"], previous_answer="old",
        feedback="check the date", suggestions=["include dates"])


def test_limit_and_latest_tie(fake, verdict, search):
    llm = fake(route("RAG"), "first", verdict("retrieval", 6), "second query", "best",
               verdict("retrieval", 6), "third query", "last", verdict("retrieval", 2))
    state = run(llm)
    assert [c.args[1] for c in search.call_args_list] == [4, 6, 8]
    assert llm.call_args_list[6].args[1]["previous_query"] == "second query"
    assert not state["verified"] and state["attempt"] == 3
    assert state["final_answer"] == "best\n\nNote: this answer could not be fully verified after 3 attempts."


def test_decline(fake, search, monkeypatch):
    sql = Mock()
    monkeypatch.setattr(sql_tool, "query_sql", sql)
    llm = fake(route("OUT_OF_SCOPE"))
    state = run(llm)
    assert state["final_answer"] == prompts.DECLINE and "NovaCart products, policies and orders" in prompts.DECLINE
    assert state["verified"] is None and llm.call_count == 1
    assert not search.called and not sql.called


def test_interactive_trace(monkeypatch, fake, capsys):
    import main

    monkeypatch.setattr("sys.argv", ["main.py", "--trace"])
    monkeypatch.setattr(main, "create_llm", lambda: fake(route("OUT_OF_SCOPE")))
    monkeypatch.setattr("builtins.input", Mock(side_effect=[QUESTION, EOFError]))
    assert main.main() == 0
    assert capsys.readouterr().out == f"Intent: OUT_OF_SCOPE\n{prompts.DECLINE}\n"


def test_cli_missing_index(monkeypatch, fake, capsys):
    import main

    monkeypatch.setattr("sys.argv", ["main.py", QUESTION])
    monkeypatch.setattr(main, "create_llm", lambda: fake(route("RAG")))
    monkeypatch.setattr(rag_tool, "retrieve", Mock(side_effect=FileNotFoundError("Run python build_index.py")))
    assert main.main() == 1
    assert capsys.readouterr().err == "Error: Run python build_index.py\n"


def test_rag_trace(monkeypatch, fake, verdict, capsys):
    import main

    def retrieve(query, limit):
        return [{"document": "policy.pdf", "page": limit, "score": 0.76543, "text": "private passage"}]

    llm = fake(route("RAG"), "old", verdict("retrieval", 4, review="Policy date:\nnot stated."),
               "updated query", "new", verdict(review="The passage states the date."))
    monkeypatch.setattr(rag_tool, "retrieve", retrieve)
    monkeypatch.setattr(main, "create_llm", lambda: llm)
    monkeypatch.setattr("sys.argv", ["main.py", "--trace", QUESTION])
    assert main.main() == 0
    output = capsys.readouterr().out
    first, second = output.split("Attempt 2:")
    assert f"Search: {QUESTION}" in first and "policy.pdf p. 4  score=0.7654" in first
    assert "Search: updated query" in second and "policy.pdf p. 6  score=0.7654" in second
    assert "private passage" not in output
    assert "Evidence check: Policy date: not stated." in first
    assert "Evidence check: The passage states the date." in second
    for attempt in (first, second):
        assert "relevance 8, correctness 8, completeness 8, evidence support 8" in attempt
        assert "evidence_sufficient: True" in attempt
        assert "Feedback: check the date" in attempt and "Suggestion: include dates" in attempt


def test_sql_trace(monkeypatch, fake, verdict, capsys):
    import main

    llm = fake(route("SQL"), "DROP TABLE orders", verdict(), "SELECT * FROM orders", "new", verdict())
    monkeypatch.setattr(main, "create_llm", lambda: llm)
    monkeypatch.setattr("sys.argv", ["main.py", "--trace", QUESTION])
    assert main.main() == 0
    output = capsys.readouterr().out
    first, second = output.split("Attempt 2:")
    assert "evidence_sufficient: False" in first and "evidence_sufficient: True" in second
    assert "SQL: DROP TABLE orders" in first and "Rows: 0" in first
    assert "Error: Expected exactly one read-only SELECT." in first
    assert "SQL: SELECT * FROM orders" in second and "Rows: 1500" in second
    assert "Error:" not in second and "ORD-00001" not in output


def test_missing_document_fact_overrides_first_approval(fake, verdict, monkeypatch):
    question = "What is the standard delivery fee below the free threshold?"
    irrelevant = [{"text": "Dumbbell Set", "document": "products.pdf", "page": 4, "score": 0.3}]
    relevant = [{"text": "Standard delivery costs USD 5.99 below USD 75.",
                 "document": "shipping.pdf", "page": 1, "score": 0.9}]
    search = Mock(side_effect=[irrelevant, relevant])
    monkeypatch.setattr(rag_tool, "retrieve", search)
    corrected = "USD 5.99 (shipping.pdf, page 1)."
    llm = fake(route("RAG"), "The documents do not say.",
               verdict(sufficient=False, feedback="Correct assessment"), "standard delivery fees",
               corrected, verdict())
    result = build_graph(llm).invoke({"question": question})
    first, second = result["history"]
    assert first["verdict"].retry_target == "retrieval" and first["verdict"].score < 7
    assert search.call_args_list == [call(question, 4), call("standard delivery fees", 6)]
    rewrite = llm.call_args_list[3].args[1]
    assert rewrite["feedback"] == first["verdict"].feedback and "missing facts" in rewrite["feedback"]
    assert llm.call_args_list[4].args[1]["evidence"] == relevant
    assert second["verdict"].evidence_sufficient and result["verified"] and result["final_answer"] == corrected


def test_wrong_filter_overrides_answer_target(fake, verdict):
    question = "Count cancelled orders."
    wrong = "SELECT count(*) FROM orders WHERE order_status = 'Returned'"
    correct = "SELECT count(*) FROM orders WHERE order_status = 'Cancelled'"
    feedback = "Filter on Cancelled instead of Returned."
    llm = fake(route("SQL"), wrong, "There are 114 cancelled orders.",
               verdict("answer", 5, sufficient=False, feedback=feedback),
               correct, "There are 152 cancelled orders.", verdict())
    result = build_graph(llm).invoke({"question": question})
    first, second = result["history"]
    assert first["verdict"].retry_target == "sql" and first["evidence"]["rows"] == [(114,)]
    prompt, data, _ = llm.call_args_list[4].args
    assert prompt == prompts.SQL and data["feedback"] == feedback and data["previous"]["sql"] == wrong
    assert llm.call_args_list[5].args[1]["evidence"]["rows"] == [(152,)]
    assert second["sql"] == correct and second["verdict"].evidence_sufficient
    assert result["verified"] and result["final_answer"] == "There are 152 cancelled orders."

import asyncio
import json
from threading import Event

import pytest
from fastapi.testclient import TestClient

from assistant import config
from gateway import demo, events, main


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.setattr(main, "embedding_model", lambda: None)
    monkeypatch.setattr(demo, "sleep", lambda _: None)
    monkeypatch.setattr(events, "create_llm", lambda **kwargs: pytest.fail("Unexpected provider"))
    monkeypatch.setattr(config, "GROQ_API_KEY", "fake-private-value")


def ask(client, question):
    response = client.post("/api/ask", json={"question": question})
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "fake-private-value" not in response.text
    result = [json.loads(line[5:]) for line in response.iter_lines() if line.startswith("data:")]
    assert [e for e in result if e["type"] in ("final", "error")] == result[-1:]
    return result


def test_demo(monkeypatch):
    hit = dict(text="30 days", page=1, document="returns.pdf", score=0.8)
    monkeypatch.setattr("assistant.tools.rag_tool.retrieve", lambda *_: [hit])
    with TestClient(main.demo) as client:
        assert client.get("/api/health").json() == {"mode": "demo", "status": "ok"}
        assert ask(client, "rag")[3]["evidence"] == [hit]
        assert ask(client, "out")[-1]["verified"] is None
        assert ask(client, "error")[-1]["code"] == "daily_limit"
        assert ask(client, "wait")[1] == dict(type="waiting", seconds=3)
        assert ask(client, "sql")[-1]["attempts"] == 1
        final = ask(client, "unverified")[-1]
        assert "more than 1,000 orders in 2025" in final["answer"]
        assert final["attempts"] == 3 and final["verified"] is False
        result = ask(client, "retry")
        assert [(e["stage"], e["attempt"]) for e in result if e["type"] == "stage"] == [
            ("classify", 1), ("query_sql", 1), ("generate", 1), ("judge", 1),
            ("generate", 2), ("judge", 2),
        ]
        assert result[3]["evidence"]["rows"] == [[1500]]
        assert result[5]["type"] == "answer"
        assert result[7]["verdict"]["evidence_review"]
        assert result[7]["verdict"]["evidence_sufficient"]
        assert [e["verdict"]["decision"] for e in result if e["type"] == "verdict"] == [
            "Rejected", "Approved",
        ]
        assert result[-1]["verified"] and result[-1]["answer"] == result[9]["answer"]


def test_live_errors(monkeypatch):
    with TestClient(main.app) as client:
        assert client.get("/api/health").json()["mode"] == "live"
        for value in ["", "  ", "a" * 501, 42, None]:
            assert client.post("/api/ask", json={"question": value}).status_code == 422
        for message, code in [("Missing GROQ_API_KEY.", "not_ready"),
                              ("Daily request limit reached.", "daily_limit"),
                              ("/private/file fake-private-value", "provider")]:
            def fail(**kwargs):
                raise RuntimeError(message)
            monkeypatch.setattr(events, "create_llm", fail)
            assert ask(client, "orders") == [events.error(code)]


def test_busy_and_disconnect(monkeypatch):
    started, release, finished = Event(), Event(), Event()
    calls = []

    def blocked(prompt, data, schema):
        calls.append(schema)
        started.set()
        assert release.wait(3)
        return json.dumps(dict(intent="SQL", reason="count"))

    def run(*args):
        try:
            return events.run(*args)
        finally:
            finished.set()

    monkeypatch.setattr(main, "run", run)
    monkeypatch.setattr(main, "KEEP_ALIVE", 0.02)
    monkeypatch.setattr(events, "create_llm", lambda **kwargs: blocked)

    async def connect():
        incoming = asyncio.Queue()
        incoming.put_nowait(dict(type="http.request", body=b'{"question":"orders"}'))
        scope = dict(type="http", method="POST", path="/api/ask", query_string=b"",
                     headers=[(b"content-type", b"application/json")])
        chunks = []

        async def send(message):
            if body := message.get("body"):
                chunks.append(body)
                if body.startswith(b":"):
                    assert await asyncio.to_thread(started.wait, 1)
                    assert await asyncio.to_thread(ask, client, "orders") == [events.error("busy")]
                    incoming.put_nowait(dict(type="http.disconnect"))

        try:
            await asyncio.wait_for(main.app(scope, incoming.get, send), 2)
            assert b"classify" in chunks[0] and chunks[-1].startswith(b":")
        finally:
            # Let the in-flight classifier finish before asyncio shuts down its executor.
            release.set()

    with TestClient(main.app) as client:
        asyncio.run(connect())
        assert finished.wait(2)
        assert calls == [demo.IntentResult]
        monkeypatch.setattr(events, "create_llm", lambda **kw: demo.scripted("out", None))
        assert ask(client, "out")[-1]["intent"] == "OUT_OF_SCOPE"


def test_static(tmp_path, monkeypatch):
    root = tmp_path / "dist"
    root.mkdir()
    (root / "index.html").write_text("NovaCart")
    (tmp_path / "outside").write_text("private")
    (root / "link").symlink_to(tmp_path / "outside")
    monkeypatch.setattr(main, "DIST", root)
    with TestClient(main.create_app(True)) as client:
        assert client.get("/").text == "NovaCart"
        for path in ("/link", "/%2e%2e/outside"):
            assert client.get(path).status_code == 404


def test_sensitive_draft_ends_stream(monkeypatch):
    def unsafe(question, mode, stopped, emit):
        emit(dict(type="answer", attempt=1, answer="fake-private-value"))
        pytest.fail("Unsafe draft accepted")

    monkeypatch.setattr(main, "run", unsafe)
    with TestClient(main.demo) as client:
        assert ask(client, "orders") == [events.error("provider")]


def test_model_startup_failure(monkeypatch):
    def unavailable():
        raise RuntimeError("/private/model")

    monkeypatch.setattr(main, "embedding_model", unavailable)
    with TestClient(main.demo) as client:
        assert ask(client, "orders") == [events.error("not_ready")]


@pytest.mark.parametrize("prefix", ["", "demo: "])
def test_sql_scenarios(prefix):
    with TestClient(main.demo) as client:
        for name in ("sql retry", "sql error"):
            result = ask(client, prefix + name)
            first, second = [e["evidence"] for e in result if e["type"] == "evidence"]
            rejected, approved = [e["verdict"] for e in result if e["type"] == "verdict"]
            assert rejected["retry_target"] == "sql" and not rejected["evidence_sufficient"]
            assert rejected["feedback"] and rejected["suggestions"]
            assert approved["decision"] == "Approved"
            if name == "sql error":
                assert "purchase_id" in first["error"] and not first["rows"]
            else:
                assert not first["error"] and "Completed" in first["sql"]
                assert 0 < first["rows"][0][0] < 1500
            assert second["rows"] == [[1500]] and not second["error"]
            assert result[-1]["verified"] and result[-1]["attempts"] == 2

        result = ask(client, prefix + "table")
        table = result[3]["evidence"]
        assert len(table["columns"]) == 9 and table["row_count"] == 1500
        assert len(table["rows"]) == 50 and all(len(row) == 9 for row in table["rows"])
        assert "50 of 1,500" in result[-1]["answer"]


@pytest.mark.parametrize("prefix", ["", "demo: "])
def test_search_scenarios(prefix, monkeypatch):
    queries = []

    def retrieve(query, limit):
        queries.append((query, limit))
        text = "Category Return Window" if query == demo.RETURN_QUESTION else "How to Return an Item"
        return [dict(text=text, page=1, document="returns.pdf", score=0.9)]

    monkeypatch.setattr("assistant.tools.rag_tool.retrieve", retrieve)
    with TestClient(main.demo) as client:
        result = ask(client, prefix + "search retry")
        assert queries == [(demo.BROAD_QUESTION, 4), (demo.RETURN_QUESTION, 6)]
        first, last = [e["verdict"] for e in result if e["type"] == "verdict"]
        assert not first["evidence_sufficient"] and first["retry_target"] == "retrieval"
        assert last["evidence_sufficient"] and last["decision"] == "Approved"
        assert result[-1]["attempts"] == 2 and "30-day" in result[-1]["answer"]
        answer = ask(client, prefix + "long")[-1]["answer"]
        assert all(part in answer for part in ("## ", "**", "\n- ", "| --- |", "returns.pdf, p. 1"))


@pytest.mark.parametrize("prefix", ["", "demo: "])
def test_demo_errors(prefix):
    with TestClient(main.demo) as client:
        for name, code in [("error", "daily_limit"), ("error provider", "provider"),
                           ("error not ready", "not_ready"), ("error busy", "busy")]:
            assert ask(client, prefix + name)[-1] == events.error(code)

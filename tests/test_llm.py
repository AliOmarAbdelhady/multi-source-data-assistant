import json
from unittest.mock import patch

import httpx
import pytest
from pydantic import BaseModel, ConfigDict, Field

from assistant import config
from assistant.llm import create_llm, structured


class Sample(BaseModel):
    model_config = ConfigDict(extra="forbid")
    score: int = Field(ge=1, le=10)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(config, "GROQ_API_KEY", "offline-placeholder")
    return create_llm()


@pytest.mark.parametrize("finish", ["stop", "length"])
def test_wire_request(client, finish):
    def reply(request, **kwargs):
        body = json.loads(request.content)
        assert body["temperature"] == 0
        assert body["reasoning_effort"] == "low"
        assert body["max_completion_tokens"] == config.MAX_COMPLETION_TOKENS
        fmt = body["response_format"]
        assert fmt["type"] == "json_schema" and fmt["json_schema"]["strict"] is True
        assert fmt["json_schema"]["schema"] == {
            "type": "object", "additionalProperties": False,
            "properties": {"score": {"type": "integer"}}, "required": ["score"],
        }
        return httpx.Response(200, request=request, json={
            "choices": [{"index": 0, "message": {"role": "assistant", "content": '{"score":8}'},
                         "finish_reason": finish}],
        })

    with patch("httpx.Client.send", side_effect=reply):
        assert client("Rate the answer", {}, Sample) == ('{"score":8}' if finish == "stop" else "")


@pytest.mark.parametrize("wait,calls", [("1.5", 4), ("900", 1), ("bad", 1)])
def test_rate_limit(client, wait, calls):
    def limited(request, **kwargs):
        return httpx.Response(429, request=request, headers={"retry-after": wait}, json={"error": "limit"})

    with patch("httpx.Client.send", side_effect=limited) as send, patch("assistant.llm.time.sleep") as sleep:
        with pytest.raises(RuntimeError, match="rate limit|Rate limit"):
            client("prompt", {}, None)
        assert send.call_count == calls and sleep.call_count == calls - 1
        if calls > 1:
            assert [call.args[0] for call in sleep.call_args_list] == [3.5, 58.5, 3.5]


def test_missing_key(monkeypatch):
    monkeypatch.setattr(config, "GROQ_API_KEY", None)
    with pytest.raises(RuntimeError, match="Missing GROQ_API_KEY"):
        create_llm()


def test_daily_limit(client):
    def daily(request, **kwargs):
        return httpx.Response(429, request=request, headers={"retry-after": "2"},
                              json={"error": {"message": "requests per day (RPD)"}})

    with patch("httpx.Client.send", side_effect=daily), patch("assistant.llm.time.sleep") as sleep:
        with pytest.raises(RuntimeError, match="Daily"):
            client("prompt", {}, None)
        sleep.assert_not_called()


def test_cli_provider_failure(client, monkeypatch, capsys):
    import main

    monkeypatch.setattr("sys.argv", ["main.py", "--trace", "NovaCart products"])
    monkeypatch.setattr(main, "create_llm", lambda: client)
    with patch("httpx.Client.send", side_effect=httpx.ConnectError("offline-placeholder")) as send:
        assert main.main() == 1
        send.assert_called_once()
    captured = capsys.readouterr()
    assert not captured.out
    assert captured.err == "Error: Groq request failed. Check the API key, model and connection.\n"


@pytest.mark.parametrize("recover", [True, False])
def test_failed_json_generation_retries_once(client, recover):
    payloads = []

    def reply(request, **kwargs):
        body = json.loads(request.content)
        payloads.append(json.loads(body["messages"][1]["content"]))
        if len(payloads) == 1 or not recover:
            return httpx.Response(400, request=request, json={
                "error": {"code": "json_validate_failed", "message": "Failed to generate JSON"}})
        return httpx.Response(200, request=request, json={
            "choices": [{"index": 0, "message": {"role": "assistant", "content": '{"score":8}'},
                         "finish_reason": "stop"}]})

    with patch("httpx.Client.send", side_effect=reply):
        result = structured(client, "Rate the answer", {}, Sample)
    assert len(payloads) == 2 and "parse_feedback" in payloads[1]
    assert result == (Sample(score=8) if recover else None)


def test_other_bad_requests_do_not_retry(client):
    def reply(request, **kwargs):
        return httpx.Response(400, request=request, json={
            "error": {"code": "invalid_request_error", "message": "json_validate_failed"}})

    with patch("httpx.Client.send", side_effect=reply) as send:
        with pytest.raises(RuntimeError, match="Groq rejected"):
            structured(client, "Rate the answer", {}, Sample)
        send.assert_called_once()


def test_live_budget_counts_retries_separately(monkeypatch, capsys):
    from tests.test_live import LiveBudget

    monkeypatch.setattr(config, "GROQ_API_KEY", "offline-placeholder")
    budget = LiveBudget()
    budget.successes = 59
    complete = budget.guard(create_llm(on_request=budget.record))

    def reply(request, **kwargs):
        if budget.retries < 2:
            return httpx.Response(429, request=request, headers={"retry-after": "6"}, json={"error": "limit"})
        return httpx.Response(200, request=request, json={
            "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"},
                         "finish_reason": "stop"}]})

    with patch("httpx.Client.send", side_effect=reply) as send, patch("assistant.llm.time.sleep") as sleep:
        assert complete("prompt", {}, None) == "ok"
        assert budget.successes == 60 and budget.retries == 2
        assert [call.args for call in sleep.call_args_list] == [(8,), (54,)]
        output = capsys.readouterr().out
        assert "waiting 8 seconds" in output and "waiting 54 seconds" in output
        with pytest.raises(pytest.fail.Exception, match="60 successful"):
            complete("prompt", {}, None)
        assert send.call_count == 3 and budget.stopped


@pytest.mark.parametrize("cause", ["provider", "daily", "retry budget", "wait budget"])
def test_live_stop_conditions(cause):
    from tests.test_live import LiveBudget

    budget = LiveBudget()

    def provider(*args):
        if cause == "retry budget":
            budget.retries = 60
            budget.record("retry", 1)
        elif cause == "wait budget":
            budget.waited = 899
            budget.record("retry", 2)
        else:
            raise RuntimeError(cause)

    with pytest.raises(pytest.fail.Exception):
        budget.guard(provider)("prompt", {}, None)
    assert budget.stopped


def test_judge_wire_order_and_completion_budget(client, verdict):
    """Check the serialized schema and leave room for reasoning beyond the visible JSON."""
    from assistant import prompts
    from assistant.state import JudgeVerdict

    content = verdict(
        "sql", 4, sufficient=False,
        review="WHERE category matches 'Electronics', status restriction not requested, no JOIN or HAVING. "
               "The selected columns, monthly grouping and revenue calculation match.",
        feedback="Remove the status restriction and retain the requested category and monthly grouping.",
    )

    def reply(request, **kwargs):
        body = json.loads(request.content)
        schema = body["response_format"]["json_schema"]["schema"]
        for fields in (schema["properties"], schema["required"]):
            assert list(fields)[:2] == ["evidence_review", "evidence_sufficient"]
        assert schema["properties"]["evidence_review"] == {"type": "string"}
        # Even at one token per UTF-8 byte, this example uses less than half the allowance.
        size = len(content.encode())
        limit = body["max_completion_tokens"]
        print("First two fields:", list(schema["properties"])[:2])
        print("Sample verdict bytes:", size, "completion token limit:", limit)
        assert size * 2 < limit
        return httpx.Response(200, request=request, json={
            "choices": [{"index": 0, "message": {"role": "assistant", "content": content},
                         "finish_reason": "stop"}]})

    with patch("httpx.Client.send", side_effect=reply) as send:
        result = structured(client, prompts.JUDGE, {}, JudgeVerdict)
    send.assert_called_once()
    assert "not requested" in result.evidence_review and not result.evidence_sufficient

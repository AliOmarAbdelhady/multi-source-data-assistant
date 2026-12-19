"""Translate graph starts and state updates into public events."""

import json
from collections.abc import Callable
from threading import Event

from assistant import config
from assistant.graph import build_graph
from assistant.llm import create_llm
from gateway.demo import graph_question, pause, scenario_name, scripted

MESSAGES = {
    "busy": "Another question is running. Try again shortly.",
    "daily_limit": "The daily request limit has been reached. Try again tomorrow.",
    "not_ready": "The assistant is not configured or its data is unavailable.",
    "provider": "The assistant could not complete the request. Please try again.",
}


def error(code: str) -> dict:
    return dict(type="error", code=code, message=MESSAGES[code])


def failure(exc: Exception) -> dict:
    setup_errors = ("Missing GROQ_API_KEY", "Index and metadata disagree")
    if isinstance(exc, FileNotFoundError) or str(exc).startswith(setup_errors):
        return error("not_ready")
    if str(exc).startswith("Daily request limit reached"):
        return error("daily_limit")
    return error("provider")


def frame(event: dict) -> str:
    data = json.dumps(event, default=str, allow_nan=False)
    if event["type"] != "error" and (
        str(config.PROJECT_ROOT) in data or (config.GROQ_API_KEY and config.GROQ_API_KEY in data)
    ):
        raise ValueError("Unsafe event")
    return f"data: {data}\n\n"


def run(question: str, demo: bool, stopped: Event, emit: Callable[[dict], None]) -> dict:
    def notify(kind: str, seconds: float) -> None:
        if kind == "retry":
            emit(dict(type="waiting", seconds=seconds))

    if demo and scenario_name(question) == "error busy":
        return error("busy")
    llm = scripted(question, notify) if demo else create_llm(on_request=notify)
    if demo:
        question = graph_question(question)
    graph = build_graph(llm)
    attempt = 0
    intent = None
    for mode, item in graph.stream({"question": question}, stream_mode=["tasks", "updates"]):
        if stopped.is_set():
            break
        if mode == "tasks":
            stage = item["name"]
            if "input" in item and stage in {"classify", "retrieve", "query_sql", "generate", "judge"}:
                number = attempt if stage == "judge" else attempt + 1
                emit(dict(type="stage", stage=stage, attempt=number))
                if demo:
                    pause()
                    if stopped.is_set():
                        break
            continue
        for update in item.values():
            if "intent" in update:
                intent = update["intent"]
                emit(dict(type="intent", intent=intent))
            if "evidence" in update:
                emit(dict(type="evidence", attempt=attempt + 1, evidence=update["evidence"]))
            if "answer" in update:
                attempt = update["attempt"]
                emit(dict(type="answer", attempt=attempt, answer=update["answer"]))
            if "verdict" in update:
                emit(dict(type="verdict", attempt=attempt, verdict=update["verdict"].model_dump()))
            if "final_answer" in update:
                return dict(type="final", answer=update["final_answer"], intent=intent,
                            verified=update["verified"], attempts=attempt)
    return error("provider")

"""The only provider adapter. All agents accept a replaceable completion function."""

import json
import math
import time
from collections.abc import Callable
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from groq import BadRequestError, RateLimitError
from langchain_groq import ChatGroq
from pydantic import BaseModel, ValidationError

from assistant import config

LLM = Callable[[str, dict, type[BaseModel] | None], str]


def response_format(model: type[BaseModel]) -> dict:
    """Keep numeric bounds in local validation, off the strict wire schema."""
    schema = model.model_json_schema()
    schema.pop("title", None)
    for field in schema["properties"].values():
        for key in ("title", "minimum", "maximum"):
            field.pop(key, None)
    return {"type": "json_schema", "json_schema": {
        "name": model.__name__, "strict": True, "schema": schema,
    }}


def retry_delay(header: str | None) -> float:
    try:
        seconds = float(header or "")
    except ValueError:
        try:
            until = parsedate_to_datetime(header or "")
            seconds = (until - datetime.now(timezone.utc)).total_seconds()
        except (ValueError, TypeError, OverflowError):
            raise RuntimeError("Rate limit reached without a valid Retry-After. Try later.") from None
    if not math.isfinite(seconds) or not 0 <= seconds <= config.MAX_RATE_LIMIT_WAIT_SECONDS:
        raise RuntimeError("Rate limit wait exceeds the allowed delay. Check the daily quota and try later.")
    return min(seconds + config.RATE_LIMIT_MARGIN_SECONDS, config.MAX_RATE_LIMIT_WAIT_SECONDS)


def create_llm(on_request: Callable[[str, float], None] | None = None) -> LLM:
    if not config.GROQ_API_KEY:
        raise RuntimeError("Missing GROQ_API_KEY. Add it to .env before asking a question.")
    client = ChatGroq(model=config.LLM_MODEL, api_key=config.GROQ_API_KEY,
                      reasoning_effort=config.REASONING_EFFORT, max_retries=0)

    def complete(prompt: str, data: dict, schema: type[BaseModel] | None = None) -> str:
        payload = json.dumps(data, default=str, ensure_ascii=False, separators=(",", ":"))
        messages = [("system", prompt), ("human", payload)]
        options = {"response_format": response_format(schema)} if schema else {}
        waited = 0.0
        for retry in range(config.MAX_RATE_LIMIT_RETRIES + 1):
            try:
                # ChatGroq replaces zero during construction, so set it at invocation.
                reply = client.invoke(messages, temperature=config.TEMPERATURE,
                                      max_completion_tokens=config.MAX_COMPLETION_TOKENS, **options)
            except BadRequestError as error:
                detail = error.body.get("error") if isinstance(error.body, dict) else None
                if schema and isinstance(detail, dict) and detail.get("code") == "json_validate_failed":
                    return ""
                raise RuntimeError("Groq rejected the request. Check the model and settings.") from None
            except RateLimitError as error:
                if "requests per day" in str(error).lower() or "rpd" in str(error).lower():
                    raise RuntimeError("Daily request limit reached. Try later.") from None
                if retry == config.MAX_RATE_LIMIT_RETRIES:
                    break
                delay = retry_delay(error.response.headers.get("retry-after"))
                # On a second 429, cover the rest of the token window and keep a retry in reserve.
                if retry == 1:
                    remaining = 60 + config.RATE_LIMIT_MARGIN_SECONDS - waited
                    delay = min(config.MAX_RATE_LIMIT_WAIT_SECONDS, max(delay, remaining))
                if on_request:
                    on_request("retry", delay)
                waited += delay
                time.sleep(delay)
                continue
            except Exception:
                raise RuntimeError("Groq request failed. Check the API key, model and connection.") from None
            if on_request:
                on_request("success", 0)
            if reply.response_metadata.get("finish_reason") == "length":
                if schema:
                    return ""
                raise RuntimeError("The model response was cut off. Try a narrower question.")
            return reply.text.strip()
        raise RuntimeError("Groq rate limit persists after retries. Try later.")

    return complete


def structured[T: BaseModel](llm: LLM, prompt: str, data: dict, model: type[T]) -> T | None:
    for retry in range(config.MAX_PARSE_RETRIES + 1):
        try:
            return model.model_validate_json(llm(prompt, data, model))
        except ValidationError:
            data = {**data, "parse_feedback": "Invalid response. Return valid JSON matching every field and range."}
    return None

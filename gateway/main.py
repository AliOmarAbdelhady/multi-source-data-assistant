"""Run with uvicorn gateway.main:app or uvicorn gateway.main:demo."""

import asyncio
from contextlib import asynccontextmanager
from threading import Event, Lock

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from assistant.config import PROJECT_ROOT
from assistant.tools.rag_index import embedding_model
from gateway.events import error, failure, frame, run

DIST = PROJECT_ROOT / "apps/web/dist"
KEEP_ALIVE = 5


class Question(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    question: str = Field(min_length=1, max_length=500)


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await asyncio.to_thread(embedding_model)
    except Exception:
        app.state.ready = False
    else:
        app.state.ready = True
    yield


def create_app(demo_mode: bool) -> FastAPI:
    api = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    lock = Lock()

    @api.exception_handler(RequestValidationError)
    async def invalid(request, exc):
        return JSONResponse({"detail": "Enter a question of 1 to 500 characters."}, 422)

    @api.get("/api/health")
    async def health():
        return {"status": "ok", "mode": "demo" if demo_mode else "live"}

    async def stream(question: str, request: Request):
        loop = asyncio.get_running_loop()
        queue = asyncio.Queue()
        stopped = Event()

        def emit(event: dict):
            loop.call_soon_threadsafe(queue.put_nowait, (frame(event), False))

        def worker():
            if not lock.acquire(blocking=False):
                loop.call_soon_threadsafe(queue.put_nowait, (frame(error("busy")), True))
                return
            try:
                result = run(question, demo_mode, stopped, emit)
                terminal = frame(result)
            except Exception as exc:
                terminal = frame(failure(exc))
            finally:
                lock.release()
            loop.call_soon_threadsafe(queue.put_nowait, (terminal, True))

        if not api.state.ready:
            yield frame(error("not_ready"))
            return
        # Starlette monitors disconnects itself before ASGI 2.4.
        version = request.scope.get("asgi", {}).get("spec_version", "2.0")
        monitor = tuple(map(int, version.split("."))) >= (2, 4)
        loop.run_in_executor(None, worker)
        try:
            deadline = loop.time() + KEEP_ALIVE
            while True:
                if monitor and await request.is_disconnected():
                    return
                try:
                    chunk, done = await asyncio.wait_for(queue.get(), 0.1 if monitor else KEEP_ALIVE)
                except TimeoutError:
                    if loop.time() >= deadline:
                        yield ": keep-alive\n\n"
                        deadline = loop.time() + KEEP_ALIVE
                    continue
                yield chunk
                if done:
                    return
                deadline = loop.time() + KEEP_ALIVE
        finally:
            stopped.set()

    @api.post("/api/ask")
    async def ask(body: Question, request: Request):
        return StreamingResponse(stream(body.question, request), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    if DIST.is_dir():
        api.mount("/", StaticFiles(directory=DIST, html=True))
    return api


app = create_app(False)
demo = create_app(True)

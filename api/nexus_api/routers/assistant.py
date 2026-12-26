"""The assistant: chats, questions answered while they are written, changes to confirm, speech."""

from __future__ import annotations

import asyncio
import json
import logging
import threading
from collections.abc import AsyncIterator
from typing import Annotated, Any

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from nexus_api.assistant import agents, chats, ideas, proposals, words
from nexus_api.assistant.choices import get_choices
from nexus_api.assistant.model import ChatModel, get_model
from nexus_api.assistant.speech import RATE, SpeechDown, SpeechToText, get_speech
from nexus_api.db import new_session
from nexus_api.deps import Caller, Db, current_account, fail
from nexus_api.models import Chat
from nexus_api.pipelines.engine import Engine

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/assistant", tags=["assistant"])

QUIET_SECONDS = 15  # with nothing to say for this long, a sign of life is sent
MOST_SPEECH_SECONDS = 120  # at a time
MOST_SPEECH_A_DAY = 1800
BYTES_A_SECOND = 2 * RATE
MOST_BYTES = BYTES_A_SECOND  # of one piece of sound
LIVE = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}

Model = Annotated[ChatModel | None, Depends(get_model)]
Speech = Annotated[SpeechToText | None, Depends(get_speech)]
Path = Annotated[str, Field(max_length=400)]
Search = Annotated[str, Field(max_length=1000)]


def _mine(chat_id: int, db: Db, caller: Caller) -> Chat:
    return chats.find(db, caller, chat_id)


Mine = Annotated[Chat, Depends(_mine)]


# The assistant and its symbol ---------------------------------------------------------------


@router.get("")
def assistant(db: Db, caller: Caller, model: Model, speech: Speech):
    x, y = caller.symbol_x, caller.symbol_y
    return {
        "connected": model is not None,
        "speech": speech is not None,
        "questions_left": chats.questions_left(db, caller),
        "questions_a_day": get_choices().daily_questions,
        "most_chats": chats.MOST_CHATS,
        "remembered_messages": get_choices().remembered_messages,
        "place": None if x is None or y is None else {"x": x, "y": y},
    }


@router.get("/ideas")
def what_to_ask(db: Db, caller: Caller, path: Path = "/", search: Search = ""):
    """What the person could ask about the screen they have open. The AI is not used."""
    return ideas.for_screen(db, caller, path, search)


class SymbolPlace(BaseModel):
    """Shares of the room that the symbol has: 0 is the left or top edge, 1 the right or bottom."""

    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


@router.put("/place", response_model=SymbolPlace)
def move_symbol(body: SymbolPlace, db: Db, caller: Caller):
    """Where the person left the symbol. It is there again after signing in anywhere."""
    caller.symbol_x, caller.symbol_y = body.x, body.y
    db.commit()
    return body


# Chats ---------------------------------------------------------------


@router.get("/chats")
def list_chats(db: Db, caller: Caller):
    return [chats.chat_out(chat) for chat in chats.list_all(db, caller)]


@router.post("/chats", status_code=status.HTTP_201_CREATED)
def new_chat(db: Db, caller: Caller):
    return chats.chat_out(chats.create(db, caller))


@router.get("/chats/{chat_id}")
def one_chat(chat: Mine, db: Db):
    return chats.chat_out(chat) | {"messages": [chats.message_out(db, m) for m in chat.messages]}


class ChatPatch(BaseModel):
    title: str = Field(min_length=1, max_length=80, pattern=r"\S")


@router.patch("/chats/{chat_id}")
def rename_chat(body: ChatPatch, chat: Mine, db: Db):
    return chats.chat_out(chats.rename(db, chat, body.title))


@router.delete("/chats/{chat_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_chat(chat: Mine, db: Db):
    chats.delete(db, chat)


# Questions ---------------------------------------------------------------


class QuestionIn(BaseModel):
    text: str = Field(min_length=1, max_length=chats.MOST_LETTERS, pattern=r"\S")
    # What the person has in front of them: the address of the portal, in two parts.
    path: Path = "/"
    search: Search = ""


@router.post("/chats/{chat_id}/questions")
def ask(body: QuestionIn, chat: Mine, db: Db, caller: Caller, model: Model):
    """Answers a question while it is written, as server-sent events. Closing it stops it."""
    if model is None:
        raise fail(503, "not-connected", "The assistant is not connected in this installation.")
    question, memory = chats.ask(db, chat, caller, body.text.strip())
    first = {
        "type": "asked",
        "chat": chats.chat_out(chat),
        "question": chats.message_out(db, question),
    }
    job = agents.Job(
        model=model,
        account_id=caller.id,
        chat_id=chat.id,
        question=question.text,
        memory=memory,
        path=body.path,
        search=body.search,
        emit=lambda event: None,
    )
    db.commit()  # gives the connection back: the answer can take minutes
    return StreamingResponse(_events(job, first), media_type="text/event-stream", headers=LIVE)


async def _events(job: agents.Job, first: dict[str, Any]) -> AsyncIterator[str]:
    loop, waiting = asyncio.get_running_loop(), asyncio.Queue()

    def emit(event: dict[str, Any]) -> None:
        try:
            loop.call_soon_threadsafe(waiting.put_nowait, event)
        except RuntimeError:  # the server is closing
            job.stop.set()

    job.emit = emit
    threading.Thread(target=job.run, name="assistant", daemon=True).start()
    try:
        yield _event(first)
        while True:
            try:
                event = await asyncio.wait_for(waiting.get(), QUIET_SECONDS)
            except TimeoutError:
                yield ": still working\n\n"
                continue
            yield _event(event)
            if event["type"] in ("done", "problem"):
                return
    finally:
        job.stop.set()  # the person stopped it or closed the page


def _event(event: dict[str, Any]) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"


# Changes ---------------------------------------------------------------


@router.post("/proposals/{number}/confirm")
def confirm(number: int, db: Db, caller: Caller, engine: Engine):
    """Does what the assistant wrote down, after checking everything again."""
    return proposals.out(proposals.confirm(db, caller, number, engine))


@router.post("/proposals/{number}/cancel")
def cancel(number: int, db: Db, caller: Caller):
    return proposals.out(proposals.cancel(db, caller, number))


# Speech ---------------------------------------------------------------


@router.websocket("/speech")
async def listen(socket: WebSocket, speech: Speech):
    """Writes down what a person says.

    First a text with the session's token, because a browser cannot send it in a header here and
    addresses end in logs. Then pieces of sound, 16 bits at 16,000 a second, and a last text,
    ``end``. Phrases come back as they are understood. The sound is never kept.
    """
    await socket.accept()
    try:
        account_id, seconds = await _who(socket)
        if speech is None:
            raise fail(503, "not-connected", "Speech is not connected in this installation.")
        await socket.send_json({"type": "ready", "seconds": seconds})
        sound = _Sound(socket, seconds)
        try:
            async for heard in speech.listen(sound.pieces()):
                said = vars(heard) | {"text": words.written(heard.text)}
                await socket.send_json({"type": "heard", **said})
        finally:
            await run_in_threadpool(chats.count_speech, account_id, sound.seconds)
        await socket.send_json({"type": "done"})
        await socket.close()
    except WebSocketDisconnect:
        return
    except (HTTPException, SpeechDown) as no:
        down = {"message": "The speech service stopped. You can go on writing."}
        problem = no.detail if isinstance(no, HTTPException) else down
        await _close(socket, problem["message"])


async def _who(socket: WebSocket) -> tuple[int, int]:
    """Who speaks, and for how many seconds they can."""
    try:
        first = await asyncio.wait_for(socket.receive_text(), 10)
        token = str(json.loads(first)["token"])
    except (TimeoutError, ValueError, KeyError, TypeError) as wrong:
        raise fail(401, "no-session", "Log in to continue.") from wrong

    def check() -> tuple[int, int]:
        with new_session() as db:
            caller = current_account(db, token)
            left = MOST_SPEECH_A_DAY - chats.speech_today(db, caller)
            return caller.id, min(left, MOST_SPEECH_SECONDS)

    account_id, seconds = await run_in_threadpool(check)
    if seconds <= 0:
        raise fail(429, "too-much-speech", "You have used the microphone a lot today. Write it.")
    return account_id, seconds


class _Sound:
    """The pieces that the browser sends, up to the time that is left."""

    def __init__(self, socket: WebSocket, seconds: int) -> None:
        self.socket, self.most, self.bytes = socket, seconds * BYTES_A_SECOND, 0

    @property
    def seconds(self) -> int:
        return -(-self.bytes // BYTES_A_SECOND)

    async def pieces(self) -> AsyncIterator[bytes]:
        while self.bytes < self.most:
            try:
                message = await asyncio.wait_for(self.socket.receive(), QUIET_SECONDS)
            except TimeoutError:
                return
            piece = message.get("bytes")
            if message["type"] == "websocket.disconnect" or piece is None:
                return  # it said "end", or the page was closed
            if len(piece) > MOST_BYTES or len(piece) % 2:
                return
            self.bytes += len(piece)
            yield piece


async def _close(socket: WebSocket, message: str) -> None:
    try:
        await socket.send_json({"type": "problem", "message": message})
        await socket.close()
    except (RuntimeError, WebSocketDisconnect):
        pass  # the browser had already left

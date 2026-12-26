"""The chats of each person: up to ten, private, and with a limit of questions a day."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from nexus_api.assistant import proposals
from nexus_api.assistant.choices import get_choices
from nexus_api.assistant.model import Said, Tokens
from nexus_api.clock import aware, now
from nexus_api.config import get_settings
from nexus_api.db import new_session
from nexus_api.deps import fail
from nexus_api.models import Account, AssistantDay, Chat, ChatMessage, ChatProposal
from nexus_api.pipelines import calendar, show

MOST_CHATS = 10
MOST_LETTERS = 4000  # of one question
MOST_REMEMBERED = 30  # messages of the chat that the model reads again
LONGEST_ANSWER = timedelta(minutes=6)  # after this, an answer that never ended is forgotten
TITLE = 60


def _locked(db: Session, caller: Account) -> None:
    """One change at a time for each person, so that two tabs cannot pass a limit together."""
    db.scalar(select(Account.id).where(Account.id == caller.id).with_for_update())


def list_all(db: Session, caller: Account) -> list[Chat]:
    return list(
        db.scalars(
            select(Chat).where(Chat.account_id == caller.id).order_by(Chat.used_at.desc(), Chat.id)
        )
    )


def find(db: Session, caller: Account, chat_id: int) -> Chat:
    chat = db.get(Chat, chat_id)
    if chat is None or chat.account_id != caller.id:
        raise fail(404, "not-found", "There is no such chat.")
    return chat


def create(db: Session, caller: Account) -> Chat:
    _locked(db, caller)
    count = db.scalar(select(func.count()).where(Chat.account_id == caller.id))
    if count >= MOST_CHATS:
        db.rollback()
        message = f"You have {MOST_CHATS} chats, which is the most. Choose one to delete."
        raise fail(409, "too-many-chats", message)
    chat = Chat(account_id=caller.id)
    db.add(chat)
    db.commit()
    return chat


def rename(db: Session, chat: Chat, title: str) -> Chat:
    chat.title = title.strip()
    db.commit()
    return chat


def delete(db: Session, chat: Chat) -> None:
    db.delete(chat)
    db.commit()


# A question ---------------------------------------------------------------


def today():
    return calendar.day_of(now(), get_settings().timezone)


def _day(db: Session, caller: Account) -> AssistantDay:
    """The counts of today. Call it with the account locked."""
    found = db.get(AssistantDay, (caller.id, today()))
    if found is None:
        counts = ("questions", "tokens_new", "tokens_kept", "tokens_reused", "tokens_written")
        found = AssistantDay(account_id=caller.id, day=today(), speech_seconds=0)
        for name in counts:
            setattr(found, name, 0)
        db.add(found)
        db.flush()
    return found


def questions_left(db: Session, caller: Account) -> int:
    used = db.get(AssistantDay, (caller.id, today()))
    return max(0, get_choices().daily_questions - (used.questions if used else 0))


def ask(db: Session, chat: Chat, caller: Account, text: str) -> tuple[ChatMessage, list[Said]]:
    """Writes the question down, and returns it with what was said before."""
    _locked(db, caller)
    db.refresh(chat)
    if chat.answering_since and aware(chat.answering_since) > now() - LONGEST_ANSWER:
        db.rollback()
        raise fail(409, "still-answering", "Wait for the answer, or stop it first.")
    day = _day(db, caller)
    most = get_choices().daily_questions
    if day.questions >= most:
        db.rollback()
        message = f"You have asked {most} questions today, which is the most. Come back tomorrow."
        raise fail(429, "too-many-questions", message)
    before = [Said(m.who, m.text) for m in chat.messages[-MOST_REMEMBERED:] if m.text]
    day.questions += 1
    question = ChatMessage(chat_id=chat.id, who="person", text=text)
    db.add(question)
    chat.answering_since = chat.used_at = now()
    if not chat.title:
        chat.title = _title(text)
    db.commit()
    db.refresh(chat)
    return question, _in_pairs(before)


def _title(text: str) -> str:
    line = " ".join(text.split())
    return line if len(line) <= TITLE else line[:TITLE].rsplit(" ", 1)[0] + "…"


def _in_pairs(said: list[Said]) -> list[Said]:
    """Question, answer, question, answer: a question that got no answer is left out."""
    kept: list[Said] = []
    for one in said:
        if one.who == "person" and kept and kept[-1].who == "person":
            kept.pop()
        if kept or one.who == "person":
            kept.append(one)
    if kept and kept[-1].who == "person":
        kept.pop()
    return kept


def answer(
    db: Session,
    chat_id: int,
    account_id: int,
    text: str,
    state: str,
    cards: list[dict[str, Any]],
    steps: list[dict[str, Any]],
    tokens: Tokens,
) -> ChatMessage | None:
    """Keeps the answer, also one that was stopped; nothing if the chat was deleted meanwhile."""
    caller = db.get(Account, account_id)
    _locked(db, caller)
    day = _day(db, caller)
    day.tokens_new += tokens.new
    day.tokens_kept += tokens.kept
    day.tokens_reused += tokens.reused
    day.tokens_written += tokens.written
    found = db.execute(
        update(Chat).where(Chat.id == chat_id).values(answering_since=None, used_at=now())
    )
    message = None
    if found.rowcount:
        message = ChatMessage(
            chat_id=chat_id, who="assistant", text=text, state=state, cards=cards, steps=steps
        )
        db.add(message)
    db.commit()
    return message


# Speech ---------------------------------------------------------------


def speech_today(db: Session, caller: Account) -> int:
    used = db.get(AssistantDay, (caller.id, today()))
    return used.speech_seconds if used else 0


def count_speech(account_id: int, seconds: int) -> None:
    with new_session() as db:
        caller = db.get(Account, account_id)
        _locked(db, caller)
        _day(db, caller).speech_seconds += seconds
        db.commit()


# As the portal gets them ---------------------------------------------------------------


def chat_out(chat: Chat) -> dict[str, Any]:
    return {
        "id": chat.id,
        "title": chat.title,
        "created_at": show.when(chat.created_at),
        "used_at": show.when(chat.used_at),
    }


def message_out(db: Session, message: ChatMessage) -> dict[str, Any]:
    return {
        "id": message.id,
        "who": message.who,
        "text": message.text,
        "state": message.state,
        "cards": [_card(db, card) for card in message.cards or []],
        "steps": message.steps or [],
        "created_at": show.when(message.created_at),
    }


def _card(db: Session, card: dict[str, Any]) -> dict[str, Any]:
    """A proposal is kept by its number, and shown as it is now."""
    if card.get("kind") != "proposal":
        return card
    found = db.get(ChatProposal, card["proposal"])
    return card | {"proposal": proposals.out(found)} if found else {"kind": "gone"}

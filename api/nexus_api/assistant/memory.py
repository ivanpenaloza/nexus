"""What the assistant remembers of a chat when it gets the next question.

The last messages, as many as ``remembered-messages`` says, and what was shown with them: a
person says "open the second one" about a ranking, not about a sentence. A change is described as
it is now, so the assistant knows whether it was confirmed.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.orm import Session

from nexus_api.assistant import proposals
from nexus_api.assistant.model import Said
from nexus_api.assistant.privacy import clean
from nexus_api.models import Chat, ChatMessage, ChatProposal

MOST_SHOWN = 12  # the newest cards
MOST_IDS = 40


@dataclass(frozen=True)
class Memory:
    said: list[Said] = field(default_factory=list)  # question, answer, question, answer
    shown: list[dict[str, Any]] = field(default_factory=list)  # oldest first
    unanswered: str | None = None  # the last question, when its answer failed or was stopped
    forgotten: int = 0  # older messages of the chat that are not here

    def about(self) -> dict[str, Any]:
        """What is not in the messages, for the context of the next question."""
        told = {
            "shown_oldest_first": self.shown,
            "question_that_got_no_answer": clean(self.unanswered),
            "older_messages_you_do_not_see": self.forgotten,
        }
        return {name: value for name, value in told.items() if value}


def of_chat(db: Session, chat: Chat, most: int) -> Memory:
    everything = list(chat.messages)
    kept = everything[-most:] if most else []
    said, unanswered = _in_pairs([m for m in kept if m.text])
    cards = [card for message in kept for card in message.cards or []]
    shown = [about for card in cards[-MOST_SHOWN:] if (about := _in_words(db, card))]
    return Memory(said, shown, unanswered, len(everything) - len(kept))


def _in_pairs(messages: list[ChatMessage]) -> tuple[list[Said], str | None]:
    """A question that got no answer is left out, because the model needs one after each. The
    last of them is returned apart, for when the person says "try again"."""
    kept: list[Said] = []
    for one in messages:
        if one.who == "person" and kept and kept[-1].who == "person":
            kept.pop()
        if kept or one.who == "person":
            kept.append(Said(one.who, one.text))
    unanswered = kept.pop().text if kept and kept[-1].who == "person" else None
    return kept, unanswered


def _in_words(db: Session, card: dict[str, Any]) -> dict[str, Any] | None:
    match card.get("kind"):
        case "ranking":
            rows = [
                {"evaluation": r["id"], "version": r["version"], card["kpi"]["name"]: r["value"]}
                for r in card["rows"][:8]
            ]
            return {"ranking": card["title"], "best_first": rows}
        case "comparison":
            rows = [
                {"evaluation": e["id"], "name": e["name"], "version": e["version"]}
                for e in card["evaluations"]
            ]
            return {"comparison": card["title"], "evaluations": rows}
        case "over_time":
            versions = Counter(e["version"] for e in card["evaluations"])
            shown = [e["id"] for e in card["evaluations"]][:MOST_IDS]
            return {"chart_over_time": card["title"], "evaluations": versions, "ids": shown}
        case "go" | "print" as kind:
            return {"opened" if kind == "go" else "printed": card["title"], "at": card["to"]}
        case "choices":
            return {"offered_as_answers": [clean(option) for option in card["options"]]}
        case "proposal":
            found = db.get(ChatProposal, card["proposal"])
            if found is None:
                return None
            now = proposals.out(found)
            told = {"change": now["title"], "state": now["state"], "result": now["result"]}
            return {name: clean(value) for name, value in told.items()}
    return None

"""The AI model that the assistant thinks with, whatever serves it.

``ChatModel`` is all that Nexus asks of it. Claude in Amazon Bedrock is the first one. For another,
write its class with the same methods and choose it in ``_connect``.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any, Literal, Protocol

from nexus_api.assistant.choices import get_choices

Effort = Literal["low", "medium", "high"]
# Hears each piece of text as it is written, and an empty text now and then in between.
# What it raises stops the model, and comes out of ``ask`` or ``answer`` unchanged.
Hear = Callable[[str], None]


class ModelDown(Exception):
    """The model did not answer, or is too busy. The same question may work later."""


class ModelRefused(Exception):
    """The service does not accept what Nexus asks: no access, or a wrong setting."""


@dataclass(frozen=True)
class Said:
    who: Literal["person", "assistant"]
    text: str


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    schema: dict[str, Any]


@dataclass(frozen=True)
class ToolCall:
    """The model asks for a tool. ``input`` is what it wrote, which can be anything."""

    id: str
    name: str
    input: Any


@dataclass(frozen=True)
class ToolResult:
    id: str
    text: str
    is_error: bool = False


@dataclass(frozen=True)
class Tokens:
    new: int = 0  # read for the first time
    kept: int = 0  # read and kept, to be cheaper next time
    reused: int = 0  # read from what was kept
    written: int = 0

    def __add__(self, other: Tokens) -> Tokens:
        return Tokens(
            self.new + other.new,
            self.kept + other.kept,
            self.reused + other.reused,
            self.written + other.written,
        )


@dataclass(frozen=True)
class Reply:
    text: str
    # done; tools: it waits for ``calls``; declined: it will not answer; too_long: it was cut.
    end: Literal["done", "tools", "declined", "too_long"]
    calls: list[ToolCall] = field(default_factory=list)
    tokens: Tokens = Tokens()


class Talk(Protocol):
    """One question and all that is needed to answer it. It remembers what was said in it."""

    def ask(self, text: str, hear: Hear) -> Reply: ...

    def answer(self, results: Sequence[ToolResult], hear: Hear, note: str = "") -> Reply:
        """Give back the results of every call of the last reply, together."""


class ChatModel(Protocol):
    name: str

    def talk(
        self,
        instructions: str,
        tools: Sequence[ToolSpec] = (),
        before: Sequence[Said] = (),
        effort: Effort = "medium",
        most_tokens: int = 16_000,
    ) -> Talk: ...


@lru_cache(maxsize=4)  # one connection for each choice, kept while it is the same
def _open(region: str, model: str, second_model: str) -> ChatModel:
    from nexus_api.assistant.bedrock import BedrockModel, client_for

    return BedrockModel(client_for(region, second_model), model)


def _connect() -> ChatModel | None:
    chosen = get_choices()
    return _open(chosen.region, chosen.model, chosen.second_model) if chosen.model else None


def get_model() -> ChatModel | None:
    """The model of this installation; None when it has none."""
    return _connect()

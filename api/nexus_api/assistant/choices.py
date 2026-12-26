"""What was chosen for the assistant: its model, its speech service and its limits.

They can be kept outside Nexus, so that whoever looks after it changes the model in one place,
without touching a computer or starting Nexus again. ``ChoiceSource`` is all that Nexus asks of
that place; AWS Parameter Store is the first one. Without one, they are the settings of
``config.py``.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, replace
from functools import lru_cache
from typing import Protocol

from nexus_api.config import get_settings

logger = logging.getLogger(__name__)

MOST_REMEMBERED = 100  # each one is read, and paid for, again with every question
SECONDS_KEPT = 300  # a change is noticed in this time
SECONDS_TO_TRY_AGAIN = 30  # after the place did not answer
NOTHING = "none"  # Parameter Store does not keep empty texts


class ChoicesDown(Exception):
    """The place where they are kept did not answer, or does not let Nexus read them."""


class ChoiceSource(Protocol):
    name: str

    def read(self) -> dict[str, str]:
        """Every choice by its name, as in ``model`` or ``daily-questions``."""


@dataclass(frozen=True)
class Choices:
    model: str = ""  # without one, the assistant is not connected
    second_model: str = ""  # answers when the first one declines
    region: str = "us-west-2"
    daily_questions: int = 100  # of each person
    # Of the open chat, questions and answers, that are read again with each question. 0 is none.
    remembered_messages: int = 30
    speech: bool = False
    speech_vocabulary: tuple[str, ...] = ()  # lists of technical terms kept in the service


def _list(text: str) -> tuple[str, ...]:
    return tuple(name.strip() for name in text.split(",") if name.strip())


def _limit(text: str) -> int:
    if not text.isdecimal():
        raise ValueError("it has to be a number")
    return int(text)


def _remembered(text: str) -> int:
    if (number := _limit(text)) > MOST_REMEMBERED:
        raise ValueError(f"it can be {MOST_REMEMBERED} at most")
    return number


def _yes_or_no(text: str) -> bool:
    if text.lower() not in ("true", "false"):
        raise ValueError("it has to be true or false")
    return text.lower() == "true"


READ_AS: dict[str, Callable[[str], object]] = {
    "model": str,
    "second-model": str,
    "region": str,
    "daily-questions": _limit,
    "remembered-messages": _remembered,
    "speech": _yes_or_no,
    "speech-vocabulary": _list,
}


def from_settings() -> Choices:
    settings = get_settings()
    return Choices(
        model=settings.assistant_model,
        second_model=settings.assistant_second_model,
        region=settings.assistant_region,
        daily_questions=settings.assistant_daily_questions,
        remembered_messages=min(settings.assistant_remembered_messages, MOST_REMEMBERED),
        speech=settings.speech,
        speech_vocabulary=_list(settings.speech_vocabulary),
    )


def understood(kept: dict[str, str], before: Choices) -> Choices:
    """The choices with what is kept outside. One written wrongly leaves the one there was."""
    changes = {}
    for name, read_as in READ_AS.items():
        text = kept.get(name, "").strip()
        if not text:
            continue
        try:
            value = read_as("" if text.lower() == NOTHING else text)
        except ValueError as wrong:
            logger.error("the choice %s of the assistant is not used: %s", name, wrong)
            continue
        changes[name.replace("-", "_")] = value
    return replace(before, **changes)


class Kept:
    """The choices of one place, read again every few minutes. If it fails, the last ones stay."""

    def __init__(self, source: ChoiceSource, clock: Callable[[], float] = time.monotonic) -> None:
        self.source, self.clock = source, clock
        self.lock = threading.Lock()
        self.choices: Choices | None = None
        self.until = 0.0

    def get(self) -> Choices:
        with self.lock:
            if self.choices is None or self.clock() >= self.until:
                self._read()
            return self.choices

    def _read(self) -> None:
        wait = SECONDS_KEPT
        try:
            read = understood(self.source.read(), from_settings())
            if self.choices is not None and read != self.choices:
                logger.info("the choices of the assistant changed: %s", read)
            self.choices = read
        except ChoicesDown as problem:
            wait = SECONDS_TO_TRY_AGAIN
            logger.warning("%s did not give the choices: %s", self.source.name, problem)
            self.choices = self.choices or from_settings()
        self.until = self.clock() + wait


@lru_cache
def _connect() -> Kept | None:
    settings = get_settings()
    if not settings.assistant_parameters:
        return None
    from nexus_api.assistant.parameter_store import ParameterStore

    return Kept(ParameterStore(settings.assistant_region, settings.assistant_parameters))


def get_choices() -> Choices:
    """What is chosen now, in this installation."""
    kept = _connect()
    return kept.get() if kept else from_settings()

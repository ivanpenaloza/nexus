"""Writing down what a person says, whatever service listens.

``SpeechToText`` is all that Nexus asks of it. Amazon Transcribe is the first one. The sound only
passes through: Nexus never keeps it.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass
from functools import lru_cache
from typing import Protocol

from nexus_api.assistant.choices import get_choices

RATE = 16_000  # samples per second, each of 16 bits, one channel


class SpeechDown(Exception):
    """The service did not answer, or stopped in the middle."""


@dataclass(frozen=True)
class Heard:
    """One phrase. While it is not final, a newer one with the same ``id`` replaces it."""

    id: str
    text: str
    is_final: bool


class SpeechToText(Protocol):
    name: str

    def listen(self, sound: AsyncIterator[bytes]) -> AsyncIterator[Heard]:
        """The phrases in the sound, as they are understood. It ends some time after the sound."""


@lru_cache(maxsize=4)
def _open(region: str, vocabulary: tuple[str, ...]) -> SpeechToText:
    from nexus_api.assistant.transcribe import Transcribe

    return Transcribe(region, list(vocabulary))


def _connect() -> SpeechToText | None:
    chosen = get_choices()
    return _open(chosen.region, chosen.speech_vocabulary) if chosen.speech else None


def get_speech() -> SpeechToText | None:
    """The service of this installation; None when it has none."""
    return _connect()

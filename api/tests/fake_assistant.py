"""An AI model and a speech service in memory. No test talks to a real one.

``Script`` is what the model will do, turn by turn: a text, or tools to use. A turn can also be a
function that gets what it was told and returns one of those. ``heard`` keeps everything that
was sent to the model, to check that nothing private is in it.
"""

from __future__ import annotations

import json
import threading
from collections.abc import AsyncIterator, Callable, Sequence
from typing import Any

from nexus_api.assistant.model import Reply, Said, Tokens, ToolCall, ToolResult, ToolSpec
from nexus_api.assistant.speech import Heard, SpeechDown

Turn = Any  # a text, a list of (tool, input), an exception, a Reply or a function


class FakeModel:
    name = "Test model"

    def __init__(self) -> None:
        self.script: list[Turn] = []
        self.specialists: dict[str, list[Turn]] = {}  # a word of the task -> its own script
        self.talks: list[FakeTalk] = []
        self.lock = threading.Lock()

    def talk(self, instructions, tools=(), before=(), effort="medium", most_tokens=16_000):
        talk = FakeTalk(self, instructions, list(tools), list(before), effort)
        with self.lock:
            self.talks.append(talk)
        return talk

    @property
    def heard(self) -> str:
        """Everything that left Nexus, in one text."""
        return "\n".join(str(part) for talk in self.talks for part in talk.heard)

    @property
    def results(self) -> list[ToolResult]:
        return [r for talk in self.talks for r in talk.heard if isinstance(r, ToolResult)]

    def result(self, index: int = -1) -> Any:
        return json.loads(self.results[index].text)


class FakeTalk:
    def __init__(self, model, instructions: str, tools: list[ToolSpec], before: list[Said], effort):
        self.model, self.tools, self.before, self.effort = model, tools, before, effort
        self.instructions = instructions
        self.heard: list[Any] = [instructions, *(t.description for t in tools), *before]
        self.script = model.script
        self.waiting: list[str] = []

    def ask(self, text: str, hear: Callable[[str], None]) -> Reply:
        assert not self.waiting
        if self.instructions.startswith("You are the specialist"):
            task = text.rpartition("</context>")[2]
            self.script = next(s for word, s in self.model.specialists.items() if word in task)
        self.heard.append(text)
        return self._next(text, hear)

    def answer(self, results: Sequence[ToolResult], hear, note: str = "") -> Reply:
        assert [r.id for r in results] == self.waiting, "every call needs its result, in order"
        self.waiting = []
        self.heard += [*results, note]
        return self._next(list(results), hear)

    def _next(self, told: Any, hear) -> Reply:
        turn = self.script.pop(0)
        while callable(turn):
            turn = turn(told)
        if isinstance(turn, Exception):
            raise turn
        if isinstance(turn, Reply):
            hear(turn.text)
            return turn
        if isinstance(turn, str):
            for word in turn.split(" "):
                hear("" if not word else f"{word} ")
            return Reply(turn, "done", tokens=Tokens(10, 20, 30, 40))
        hear("")
        calls = [ToolCall(f"call-{n}", name, given) for n, (name, given) in enumerate(turn)]
        self.waiting = [call.id for call in calls]
        return Reply("", "tools", calls, Tokens(1, 2, 3, 4))


class FakeSpeech:
    """Writes down one word for each second of sound."""

    name = "Test speech"

    def __init__(self, words: str = "compara las versiones") -> None:
        self.words, self.is_down, self.bytes = words.split(), False, 0

    async def listen(self, sound: AsyncIterator[bytes]) -> AsyncIterator[Heard]:
        if self.is_down:
            raise SpeechDown("nobody answers")
        said: list[str] = []
        async for piece in sound:
            self.bytes += len(piece)
            if len(said) < len(self.words):
                said.append(self.words[len(said)])
                yield Heard("1", " ".join(said), False)
        yield Heard("1", " ".join(said), True)

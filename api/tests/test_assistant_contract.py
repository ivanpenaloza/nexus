"""What every AI model and every speech service must do for Nexus.

Each test runs on the one in memory and on the adapter of Bedrock, which here talks to a Bedrock
in memory. The real ones take part, and are paid, only when they are asked for:
    NEXUS_LIVE_ASSISTANT=yes pytest -n0 -k real tests/test_assistant_contract.py
"""

import asyncio
import base64
import json
import math
import os
import re
import struct
from binascii import crc32
from pathlib import Path
from types import SimpleNamespace

import httpx2
import pytest
from anthropic import DefaultHttpxClient

from nexus_api.assistant import transcribe, words
from nexus_api.assistant.bedrock import BedrockModel, client_for
from nexus_api.assistant.model import (
    ModelDown,
    ModelRefused,
    Reply,
    Said,
    ToolResult,
    ToolSpec,
)
from nexus_api.assistant.speech import Heard, SpeechDown
from tests.fake_assistant import FakeModel, FakeSpeech

LIVE = os.environ.get("NEXUS_LIVE_ASSISTANT") == "yes"
CODE = Path(__file__).parents[1] / "nexus_api"
WEATHER = ToolSpec(
    "weather",
    "The weather of a city.",
    {"type": "object", "properties": {"city": {"type": "string"}}, "required": ["city"]},
)


def frame(event: dict) -> bytes:
    """One message as AWS sends it: lengths, headers, content and their checksums."""
    payload = json.dumps({"bytes": base64.b64encode(json.dumps(event).encode()).decode()}).encode()
    named = {":event-type": "chunk", ":content-type": "application/json", ":message-type": "event"}
    headers = b"".join(
        bytes([len(k)]) + k.encode() + b"\x07" + struct.pack(">H", len(v)) + v.encode()
        for k, v in named.items()
    )
    prelude = struct.pack(">II", 16 + len(headers) + len(payload), len(headers))
    start = prelude + struct.pack(">I", crc32(prelude))
    body = start + headers + payload
    return body + struct.pack(">I", crc32(body))


class FakeBedrock:
    """Answers as ``bedrock-runtime`` does when it streams, from the same scripts."""

    ENDS = {
        "done": "end_turn",
        "tools": "tool_use",
        "declined": "refusal",
        "too_long": "max_tokens",
    }

    def __init__(self) -> None:
        self.script: list = []
        self.requests: list[dict] = []
        self.models: list[str] = []

    def __call__(self, request) -> httpx2.Response:
        assert request.url.host == "bedrock-runtime.us-west-2.amazonaws.com"
        self.models.append(re.search(r"/model/([^/]+)/", str(request.url))[1])
        self.requests.append(json.loads(request.content))
        turn = self.script.pop(0)
        if isinstance(turn, ModelDown):
            return httpx2.Response(503, json={"message": "busy"})
        if isinstance(turn, ModelRefused):
            return httpx2.Response(403, json={"message": "no access"})
        content = b"".join(frame(event) for event in self._events(turn))
        kind = {"content-type": "application/vnd.amazon.eventstream"}
        return httpx2.Response(200, content=content, headers=kind)

    def _events(self, turn):
        end, blocks = "done", []
        if isinstance(turn, Reply):
            end, turn = turn.end, turn.text
        thinking = {"type": "thinking", "thinking": "", "signature": ""}
        if end != "declined":
            blocks.append((thinking, [{"type": "signature_delta", "signature": "signed"}]))
        if end == "declined":
            pass  # it is declined before anything is written
        elif isinstance(turn, str):
            words = [{"type": "text_delta", "text": f"{w} "} for w in turn.split()]
            blocks.append(({"type": "text", "text": ""}, words))
        else:
            end = "tools"
            for n, (name, given) in enumerate(turn):
                block = {"type": "tool_use", "id": f"toolu_{n}", "name": name, "input": {}}
                pieces = re.findall(r".{1,7}", json.dumps(given))
                deltas = [{"type": "input_json_delta", "partial_json": p} for p in pieces]
                blocks.append((block, deltas))
        usage = {"input_tokens": 10, "output_tokens": 1}
        usage |= {"cache_creation_input_tokens": 20, "cache_read_input_tokens": 30}
        message = {"id": "msg_1", "type": "message", "role": "assistant", "content": []}
        message |= {"model": self.models[-1], "stop_reason": None, "usage": usage}
        yield {"type": "message_start", "message": message | {"stop_sequence": None}}
        for index, (block, deltas) in enumerate(blocks):
            yield {"type": "content_block_start", "index": index, "content_block": block}
            for delta in deltas:
                yield {"type": "content_block_delta", "index": index, "delta": delta}
            yield {"type": "content_block_stop", "index": index}
        ending = {"stop_reason": self.ENDS[end], "stop_sequence": None}
        yield {"type": "message_delta", "delta": ending, "usage": {"output_tokens": 40}}
        yield {"type": "message_stop"}


def bedrock(second: str = "") -> tuple[BedrockModel, FakeBedrock]:
    service = FakeBedrock()
    http = DefaultHttpxClient(transport=httpx2.MockTransport(service))
    keys = {"aws_access_key": "a", "aws_secret_key": "b", "aws_session_token": "c"}
    client = client_for("us-west-2", second, http_client=http, **keys)
    client.max_retries = 0
    return BedrockModel(client, "us.anthropic.claude-opus-5-6"), service


@pytest.fixture(params=["memory", "bedrock"])
def made(request):
    """A model, and the list of what it will do."""
    if request.param == "memory":
        fake = FakeModel()
        return fake, fake.script
    model, service = bedrock()
    return model, service.script


def nothing(_text: str) -> None:
    pass


# The model ----------------------------------------------------------------


def test_text_arrives_in_pieces_and_whole(made):
    model, script = made
    script.append("KS es una distancia.")
    pieces = []
    reply = model.talk("Be brief.").ask("¿qué es KS?", pieces.append)
    assert reply.end == "done"
    assert reply.text.strip() == "KS es una distancia."
    assert "".join(pieces).strip() == reply.text.strip()
    assert len([p for p in pieces if p]) == 4
    assert (reply.tokens.new, reply.tokens.kept, reply.tokens.reused) == (10, 20, 30)
    assert reply.tokens.written == 40


def test_it_asks_for_tools_and_goes_on_with_all_the_results(made):
    model, script = made
    script += [
        [("weather", {"city": "León"}), ("weather", {"city": "Mérida"})],
        "Calor en las dos.",
    ]
    talk = model.talk("Be brief.", [WEATHER])
    reply = talk.ask("¿qué tiempo hace?", nothing)
    assert reply.end == "tools"
    assert [(c.name, c.input) for c in reply.calls] == [
        ("weather", {"city": "León"}),
        ("weather", {"city": "Mérida"}),
    ]
    assert len({c.id for c in reply.calls}) == 2
    results = [ToolResult(c.id, "31 °C") for c in reply.calls]
    assert talk.answer(results, nothing).text.strip() == "Calor en las dos."


@pytest.mark.parametrize("end", ["declined", "too_long"])
def test_it_says_how_it_ended(made, end):
    model, script = made
    script.append(Reply("Son", end))
    reply = model.talk("Be brief.").ask("hola", nothing)
    assert (reply.end, reply.calls) == (end, [])


@pytest.mark.parametrize("problem", [ModelDown, ModelRefused])
def test_its_problems_have_the_names_of_nexus(made, problem):
    model, script = made
    script.append(problem("x"))
    with pytest.raises(problem):
        model.talk("Be brief.").ask("hola", nothing)


def test_whoever_listens_can_stop_it(made):
    class Enough(Exception):
        pass

    def stop(text):
        if text:
            raise Enough

    model, script = made
    script.append("uno dos tres")
    with pytest.raises(Enough):
        model.talk("Be brief.").ask("cuenta", stop)


# Only Bedrock ----------------------------------------------------------------


def test_what_is_sent_to_bedrock():
    model, service = bedrock()
    service.script += [[("weather", {"city": "León"})], "Calor."]
    talk = model.talk("Be brief.", [WEATHER], [Said("person", "a"), Said("assistant", "b")], "low")
    reply = talk.ask("¿León?", nothing)
    talk.answer([ToolResult(reply.calls[0].id, "31 °C", True)], nothing, "Answer now.")

    first, second = service.requests
    assert first["thinking"] == {"type": "adaptive"}
    assert first["output_config"] == {"effort": "low"}
    assert "temperature" not in first and "tool_choice" not in first
    assert first["system"][0]["cache_control"] == {"type": "ephemeral"}
    assert first["tools"][0]["input_schema"] == WEATHER.schema
    assert [m["role"] for m in first["messages"]] == ["user", "assistant", "user"]
    assert "metadata" not in first

    # What it wrote goes back exactly as it was, its signed thinking included.
    asked, wrote, results = second["messages"][2:]
    assert wrote["content"][0] == {"type": "thinking", "thinking": "", "signature": "signed"}
    assert wrote["content"][1]["input"] == {"city": "León"}
    assert [part["type"] for part in results["content"]] == ["tool_result", "text"]
    assert results["content"][0]["is_error"] is True
    marks = [p for m in second["messages"] for p in m["content"] if "cache_control" in p]
    assert marks == [results["content"][-1]]  # one place moves; the others are never edited
    assert asked["content"] == [{"type": "text", "text": "¿León?"}]


def test_a_declined_question_goes_to_the_second_model():
    model, service = bedrock("us.anthropic.claude-opus-5-5")
    service.script += [Reply("", "declined"), "Claro.", "Sigo."]
    talk = model.talk("Be brief.")
    reply = talk.ask("hola", nothing)
    assert (reply.end, reply.text.strip()) == ("done", "Claro.")
    talk.ask("¿y ahora?", nothing)
    assert [name.rpartition("-")[2] for name in service.models] == ["6", "5", "5"]


def test_without_credentials_it_is_refused(monkeypatch, tmp_path):
    for name in ("AWS_PROFILE", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("AWS_EC2_METADATA_DISABLED", "true")
    monkeypatch.setenv("AWS_CONFIG_FILE", str(tmp_path / "none"))
    monkeypatch.setenv("AWS_SHARED_CREDENTIALS_FILE", str(tmp_path / "none"))
    model = BedrockModel(client_for("us-west-2", ""), "us.anthropic.claude-opus-5-6")
    with pytest.raises(ModelRefused):
        model.talk("x").ask("hola", nothing)


def test_with_old_keys_it_is_refused(old_aws_keys):
    model = BedrockModel(client_for("us-west-2", ""), "us.anthropic.claude-opus-5-6")
    with pytest.raises(ModelRefused):
        model.talk("x").ask("hola", nothing)


def test_only_the_adapters_know_the_services():
    adapters = {
        "assistant/bedrock.py",
        "assistant/transcribe.py",
        "assistant/parameter_store.py",
        "ses.py",
    }
    for path in CODE.rglob("*.py"):
        name = str(path.relative_to(CODE))
        if name not in adapters:
            found = re.findall(
                r"^\s*(?:from|import) (?:anthropic|boto|aws_|smithy).*$", path.read_text(), re.M
            )
            assert not found, (name, found)


# Speech ----------------------------------------------------------------


class FakeTranscribe:
    """The library's client, as Transcribe uses it. It hears one word in each piece."""

    def __init__(self, words: str, problem: Exception | None = None) -> None:
        self.words, self.problem = words.split(), problem
        self.sent, self.request, self.is_closed = [], {}, False
        self.events: asyncio.Queue = asyncio.Queue()
        self.input_stream = SimpleNamespace(send=self._send, close=self._close)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return None

    async def start_stream_transcription(self, **request):
        self.request = request
        if self.problem:
            raise self.problem
        return self

    async def _send(self, event) -> None:
        self.sent.append(event.value.audio_chunk)
        if len(self.sent) <= len(self.words):
            await self.events.put((" ".join(self.words[: len(self.sent)]), True))

    async def _close(self) -> None:
        self.is_closed = True
        await self.events.put((" ".join(self.words), False))
        await self.events.put(None)

    async def await_output(self):
        return None, self._read()

    async def _read(self):
        while (found := await self.events.get()) is not None:
            text, is_partial = found
            said = SimpleNamespace(transcript=text)
            result = SimpleNamespace(result_id="1", is_partial=is_partial, alternatives=[said])
            transcript = SimpleNamespace(results=[result])
            yield transcribe.TranscriptResultStreamTranscriptEvent(
                value=SimpleNamespace(transcript=transcript)
            )


def listen(service, pieces: int = 3) -> list[Heard]:
    async def sound():
        for _ in range(pieces):
            yield b"\0\0" * 1600

    async def collect():
        return [heard async for heard in service.listen(sound())]

    return asyncio.run(collect())


def amazon(client) -> transcribe.Transcribe:
    async def connect(_region):
        return client

    return transcribe.Transcribe("us-west-2", ["nexus-es", "nexus-en"], connect)


@pytest.mark.parametrize("which", ["memory", "transcribe"])
def test_phrases_arrive_while_they_are_said(which):
    said = "compara las versiones"
    service = FakeSpeech(said) if which == "memory" else amazon(FakeTranscribe(said))
    heard = listen(service)
    assert [h.text for h in heard] == ["compara", "compara las", said, said]
    assert [h.is_final for h in heard] == [False, False, False, True]
    assert len({h.id for h in heard}) == 1


@pytest.mark.parametrize("which", ["memory", "transcribe"])
def test_speech_problems_have_the_name_of_nexus(which):
    service = FakeSpeech() if which == "memory" else amazon(FakeTranscribe("", OSError("cut")))
    if which == "memory":
        service.is_down = True
    with pytest.raises(SpeechDown):
        listen(service)


def test_what_is_asked_of_transcribe():
    client = FakeTranscribe("hola")
    listen(amazon(client), pieces=2)
    assert client.request["language_options"] == "es-US,en-US"
    assert client.request["vocabulary_names"] == "nexus-es,nexus-en"
    assert client.request["media_sample_rate_hertz"] == 16_000
    assert len(client.sent) == 2
    assert client.is_closed


@pytest.mark.parametrize(
    ("heard", "written"),
    [
        # As Amazon Transcribe wrote them on 2026-12-26, for sentences that were spoken to it.
        ("¿Cuál es el mejor modelo de XG Bust del 2026?", "XGBoost"),
        ("Which XG boost model from 2026 is the best?", "XGBoost"),
        ("Enséñame la curva rock y el índice de génie", "la curva ROC y el índice de gini"),
        ("Show me the rock curve", "the ROC curve"),
        ("Put the rock curves together", "the ROC curves"),
        ("Qué corridas de ML flow tiene el modelo de light GBM?", "de MLflow tiene"),
        ("Which runs belong to the light GBM model?", "the LightGBM model"),
        ("Está funcionando air flow", "funcionando Airflow"),
        ("What was the PSI of the August data set?", "August dataset?"),
        ("comparada con el bass line.", "el baseline."),
        ("el recall y el F uno por versión", "el F1 por"),
    ],
)
def test_terms_written_as_they_sound_are_put_right(heard, written):
    assert written in words.written(heard)


@pytest.mark.parametrize(
    "said",
    [
        "The band plays rock at the air show",
        "Compara el AUC, el KS y el PSI de la versión 1",
        "the first line of the data science set",
        "Half one and half two, x boost",
        "",
    ],
)
def test_nothing_else_is_changed(said):
    assert words.written(said) == said


def test_the_technical_terms_are_up_to_date():
    """After a new KPI, make the lists again; ``words.py`` says how."""
    stack = Path(__file__).parents[2] / "infra/terraform/stacks/assistant"
    for name in words.LANGUAGES.values():
        assert (stack / name).read_text(encoding="utf-8") == words.table()
    rows = [line.split("\t") for line in words.table().splitlines()[1:]]
    for said, *empty, _written in rows:
        assert empty == ["", ""]
        assert re.fullmatch(r"(?:[A-Za-z]+|(?:[A-Z]\.)+)(?:-(?:[A-Za-z]+|(?:[A-Z]\.)+))*", said), (
            said
        )


def test_speech_that_never_starts_does_not_wait_for_ever(monkeypatch):
    """What the library does today when it finds no credentials."""
    client = FakeTranscribe("hola")

    async def never(**_request):
        await asyncio.Event().wait()

    client.start_stream_transcription = never
    monkeypatch.setattr(transcribe, "SECONDS_TO_START", 0.05)
    with pytest.raises(SpeechDown):
        listen(amazon(client))


# The real ones ----------------------------------------------------------------


@pytest.mark.skipif(not LIVE, reason="only when it is asked for, because it is paid")
def test_the_real_model_uses_a_tool_and_answers():
    name = os.environ["NEXUS_ASSISTANT_MODEL"]
    second = os.environ.get("NEXUS_ASSISTANT_SECOND_MODEL", "")
    model = BedrockModel(client_for("us-west-2", second), name)
    talk = model.talk("Use the tool, then answer in one sentence.", [WEATHER], effort="low")
    reply = talk.ask("¿Qué tiempo hace en León?", nothing)
    assert reply.end == "tools" and reply.calls[0].name == "weather"
    end = talk.answer([ToolResult(c.id, "31 °C, sunny") for c in reply.calls], nothing)
    assert end.end == "done" and "31" in end.text


@pytest.mark.skipif(not LIVE, reason="only when it is asked for, because it is paid")
def test_the_real_speech_service_listens():
    async def tone():
        for n in range(20):
            samples = (int(3000 * math.sin(i / 9)) for i in range(n * 1600, (n + 1) * 1600))
            yield struct.pack("<1600h", *samples)
            await asyncio.sleep(0.1)

    async def collect():
        return [h async for h in transcribe.Transcribe("us-west-2", []).listen(tone())]

    asyncio.run(collect())  # a tone has no words: it must only end well

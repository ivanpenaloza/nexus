"""Amazon Transcribe, while the person speaks. Nothing else in Nexus knows its library."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator, Callable
from typing import Any

from aws_sdk_transcribe_streaming import (
    AsyncTranscribeStreamingClient,
    AsyncTranscribeStreamingConfig,
)
from aws_sdk_transcribe_streaming.models import (
    AudioEvent,
    AudioStreamAudioEvent,
    TranscriptResultStreamTranscriptEvent,
)
from smithy_core.exceptions import SmithyError
from smithy_http.aio.crt import AWSCRTHTTPClient

from nexus_api.assistant.speech import RATE, Heard, SpeechDown

logger = logging.getLogger(__name__)

# It tells by itself which of the two is spoken. The service has no Mexican Spanish when it
# listens live; the Spanish of the United States is the nearest one.
LANGUAGES = "es-US,en-US"
# The library waits for ever when it finds no credentials, so the wait ends here.
SECONDS_TO_START = 8


async def client_for(region: str) -> AsyncTranscribeStreamingClient:
    config = await AsyncTranscribeStreamingConfig.resolve(
        region=region, transport=AWSCRTHTTPClient()
    )
    return AsyncTranscribeStreamingClient(config=config)


class Transcribe:
    name = "Amazon Transcribe"

    def __init__(self, region: str, words: list[str], connect: Callable = client_for) -> None:
        self.region, self.connect = region, connect
        # It is not asked to settle its words early: then it understands fewer technical terms.
        self.request: dict[str, Any] = {
            "identify_language": True,
            "language_options": LANGUAGES,
            "preferred_language": "es-US",
            "media_sample_rate_hertz": RATE,
            "media_encoding": "pcm",
        }
        if words:
            self.request["vocabulary_names"] = ",".join(words)

    async def listen(self, sound: AsyncIterator[bytes]) -> AsyncIterator[Heard]:
        try:
            async with await self.connect(self.region) as client:
                async with asyncio.timeout(SECONDS_TO_START):
                    stream = await client.start_stream_transcription(**self.request)
                async with stream:
                    sending = asyncio.create_task(_send(stream, sound))
                    try:
                        _, answers = await stream.await_output()
                        async for event in answers or _nothing():
                            for heard in _phrases(event):
                                yield heard
                        await sending
                    finally:
                        sending.cancel()
        except (SmithyError, OSError, RuntimeError) as problem:
            logger.warning("the speech service stopped: %s: %s", type(problem).__name__, problem)
            raise SpeechDown(type(problem).__name__) from problem


async def _nothing() -> AsyncIterator[Any]:
    raise SpeechDown("it gave no answer")
    yield


async def _send(stream: Any, sound: AsyncIterator[bytes]) -> None:
    try:
        async for piece in sound:
            await stream.input_stream.send(
                AudioStreamAudioEvent(value=AudioEvent(audio_chunk=piece))
            )
    finally:
        await stream.input_stream.close()


def _phrases(event: Any) -> list[Heard]:
    if not isinstance(event, TranscriptResultStreamTranscriptEvent):
        raise SpeechDown(type(event).__name__)
    results = (event.value.transcript.results if event.value.transcript else None) or []
    return [
        Heard(result.result_id or "", result.alternatives[0].transcript, not result.is_partial)
        for result in results
        if result.alternatives and result.alternatives[0].transcript
    ]

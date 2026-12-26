"""Claude in Amazon Bedrock. Nothing else in Nexus knows its names or its library."""

from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from typing import Any

import anthropic
from anthropic import AnthropicBedrock, BetaFallbackState, BetaRefusalFallbackMiddleware
from botocore.exceptions import BotoCoreError, ClientError

from nexus_api.assistant.model import (
    Effort,
    Hear,
    ModelDown,
    ModelRefused,
    Reply,
    Said,
    Talk,
    Tokens,
    ToolCall,
    ToolResult,
    ToolSpec,
)

logger = logging.getLogger(__name__)

SECONDS = 300
UNREADABLE_TRIES = 3
KEEP = {"cache_control": {"type": "ephemeral"}}
ENDS = {
    "tool_use": "tools",
    "refusal": "declined",
    "max_tokens": "too_long",
    "model_context_window_exceeded": "too_long",
}


def client_for(region: str, second_model: str, **options: Any) -> AnthropicBedrock:
    """The credentials are the ones AWS finds by itself; Nexus never holds them."""
    others = [{"model": second_model}] if second_model else []
    return AnthropicBedrock(
        aws_region=region,
        timeout=SECONDS,
        max_retries=2,
        middleware=[BetaRefusalFallbackMiddleware(others)] if others else [],
        **options,
    )


class BedrockModel:
    name = "Claude in Amazon Bedrock"

    def __init__(self, client: AnthropicBedrock, model: str) -> None:
        self.client, self.model = client, model

    def talk(
        self,
        instructions: str,
        tools: Sequence[ToolSpec] = (),
        before: Sequence[Said] = (),
        effort: Effort = "medium",
        most_tokens: int = 16_000,
    ) -> Talk:
        request = {
            "model": self.model,
            "max_tokens": most_tokens,
            "thinking": {"type": "adaptive"},
            "output_config": {"effort": effort},
            "system": [{"type": "text", "text": instructions, **KEEP}],
        }
        if tools:
            request["tools"] = [
                {
                    "name": tool.name,
                    "description": tool.description,
                    "input_schema": tool.schema,
                    "eager_input_streaming": True,
                }
                for tool in tools
            ]
        said = [
            {
                "role": "user" if one.who == "person" else "assistant",
                "content": [{"type": "text", "text": one.text}],
            }
            for one in before
            if one.text.strip()
        ]
        return _Talk(self.client, request, said)


class _Talk:
    """The messages are only ever added to: Claude refuses a conversation that was edited."""

    def __init__(self, client, request: dict[str, Any], messages: list[dict[str, Any]]) -> None:
        self.client, self.request, self.messages = client, request, messages
        self.second = BetaFallbackState()  # after a switch, the talk stays with the second model

    def ask(self, text: str, hear: Hear) -> Reply:
        return self._send([{"type": "text", "text": text}], hear)

    def answer(self, results: Sequence[ToolResult], hear: Hear, note: str = "") -> Reply:
        content: list[dict[str, Any]] = [
            {
                "type": "tool_result",
                "tool_use_id": result.id,
                "content": result.text,
                "is_error": result.is_error,
            }
            for result in results
        ]
        if note:
            content.append({"type": "text", "text": note})
        return self._send(content, hear)

    def _send(self, content: list[dict[str, Any]], hear: Hear) -> Reply:
        self.messages.append({"role": "user", "content": content})
        # What is read again and again in one question is kept by the service, up to here.
        marked = [*content[:-1], content[-1] | KEEP]
        messages = [*self.messages[:-1], {"role": "user", "content": marked}]
        final = _guarded(lambda: self._stream(messages, hear))
        self.messages.append({"role": "assistant", "content": final.content})
        end = ENDS.get(final.stop_reason, "done")
        calls = [b for b in final.content if b.type == "tool_use"] if end == "tools" else []
        used = final.usage
        return Reply(
            text="".join(b.text for b in final.content if b.type == "text"),
            end=end,
            calls=[ToolCall(b.id, b.name, b.input) for b in calls],
            tokens=Tokens(
                new=used.input_tokens or 0,
                kept=used.cache_creation_input_tokens or 0,
                reused=used.cache_read_input_tokens or 0,
                written=used.output_tokens or 0,
            ),
        )

    def _stream(self, messages: list[dict[str, Any]], hear: Hear):
        for _ in range(UNREADABLE_TRIES):
            with (
                self.second,
                self.client.beta.messages.stream(**self.request, messages=messages) as stream,
            ):
                events = iter(stream)
                while True:
                    try:
                        event = next(events, None)
                    except ValueError:
                        break  # it wrote a tool's input that nobody can read: ask again
                    if event is None:
                        return stream.get_final_message()
                    hear(event.text if event.type == "text" else "")
        raise ModelDown("it kept writing what cannot be read")


def _guarded(call: Callable[[], Any]) -> Any:
    try:
        return call()
    except RuntimeError as problem:
        if "credentials" not in str(problem):
            raise
        logger.error("Nexus has no AWS credentials for the assistant")
        raise ModelRefused("no credentials") from problem
    except (anthropic.AnthropicError, BotoCoreError, ClientError) as problem:
        code = getattr(problem, "status_code", 0)
        kind = type(problem).__name__
        if isinstance(problem, anthropic.APIStatusError) and 400 <= code < 500 and code != 429:
            # Written for whoever looks after the server; people are told in plain words.
            logger.error("the model does not accept what Nexus asks: %s", problem)
            raise ModelRefused(kind) from problem
        logger.warning("the model did not answer: %s: %s", kind, problem)
        raise ModelDown(kind) from problem

"""Async wrappers around the synchronous LLM SDKs.

The streaming endpoint is an async generator.  Calling the blocking Groq /
OpenRouter / Gemini SDKs directly from it stalls the whole event loop, so
every network call is pushed onto a worker thread with ``asyncio.to_thread``.

The helpers preserve streaming semantics: chunks are pulled from the blocking
iterator one at a time on a worker thread, so the event loop keeps serving
other requests while the model is thinking.
"""

import asyncio
from typing import Any, AsyncIterator, Callable, Iterator, List, Optional

_SENTINEL = object()


async def pull_from_sync_iterator(iterator: Iterator[Any]) -> AsyncIterator[Any]:
    """Turn a blocking iterator into an async iterator without blocking the loop."""
    while True:
        item = await asyncio.to_thread(next, iterator, _SENTINEL)
        if item is _SENTINEL:
            return
        yield item


async def run_blocking(fn: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """Run a blocking callable on a worker thread."""
    return await asyncio.to_thread(fn, *args, **kwargs)


async def stream_groq(
    api_key: str,
    model: str,
    messages: List[dict],
    temperature: float = 0.1,
    max_tokens: int = 2048,
) -> AsyncIterator[str]:
    """Yield token strings from Groq without blocking the event loop."""
    from groq import Groq

    client = Groq(api_key=api_key)
    completion = await run_blocking(
        client.chat.completions.create,
        model=model,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
        stream=True,
    )

    def _tokens() -> Iterator[str]:
        for chunk in completion:
            delta = chunk.choices[0].delta if chunk.choices else None
            token = (getattr(delta, "content", None) or "") if delta else ""
            if token:
                yield token

    async for token in pull_from_sync_iterator(_tokens()):
        yield token


async def stream_openrouter(
    api_key: str,
    model: str,
    messages: List[dict],
    temperature: float = 0.1,
    max_tokens: int = 2048,
    timeout: int = 120,
) -> AsyncIterator[str]:
    """Yield token strings from OpenRouter without blocking the event loop."""
    import requests

    response = await run_blocking(
        requests.post,
        "https://openrouter.ai/api/v1/chat/completions",
        json={
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": True,
        },
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        timeout=timeout,
    )

    if response.status_code != 200:
        raise RuntimeError(f"OpenRouter returned {response.status_code}: {response.text[:300]}")

    # Force UTF-8: SSE responses have no charset, so requests would
    # otherwise default to Latin-1 and mangle unicode (e.g. en-dashes).
    response.encoding = "utf-8"

    import json as _json

    def _tokens() -> Iterator[str]:
        for line in response.iter_lines(decode_unicode=True):
            if not line or not line.startswith("data:"):
                continue
            payload = line[6:].strip()
            if payload == "[DONE]":
                break
            try:
                chunk = _json.loads(payload)
                token = chunk.get("choices", [{}])[0].get("delta", {}).get("content") or ""
            except Exception:
                continue
            if token:
                yield token

    async for token in pull_from_sync_iterator(_tokens()):
        yield token


async def stream_gemini(
    api_key: str,
    model: str,
    contents: List[Any],
    system_instruction: str,
    temperature: float = 0.1,
) -> AsyncIterator[str]:
    """Yield token strings from Gemini without blocking the event loop."""
    from google import genai
    from google.genai import types

    # `system_instruction` (developer instruction) is only available on the
    # v1beta API version, so pin the Gemini client to v1beta.
    client = genai.Client(api_key=api_key, http_options=types.HttpOptions(api_version="v1beta"))

    response = await run_blocking(
        client.models.generate_content_stream,
        model=model,
        contents=contents,
        config=types.GenerateContentConfig(
            system_instruction=system_instruction,
            temperature=temperature,
        ),
    )

    def _tokens() -> Iterator[str]:
        for chunk in response:
            token = getattr(chunk, "text", "") or ""
            if token:
                yield token

    async for token in pull_from_sync_iterator(_tokens()):
        yield token

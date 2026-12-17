import json
import os
import urllib.request
from google import genai
from google.genai import types
from app.config import settings
from typing import List


def _is_api_key_valid() -> bool:
    return bool(settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "your_gemini_api_key_here")


client = None
if _is_api_key_valid():
    try:
        client = genai.Client(api_key=settings.GEMINI_API_KEY)
    except Exception as e:
        print(f"Error initializing Google GenAI client: {e}")


def _embed_via_openrouter(text: str) -> List[float]:
    or_key = (os.getenv("OPENROUTER_API_KEY", "") or settings.OPENROUTER_API_KEY or "").strip()
    if not or_key:
        return [0.0] * 768
    payload = json.dumps({
        "model": "google/gemini-embedding-2",
        "input": text[:8000],
        "dimensions": 768,
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://openrouter.ai/api/v1/embeddings",
        data=payload,
        headers={"Authorization": f"Bearer {or_key}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return list(data["data"][0]["embedding"])


def _embed_gemini_2(text: str) -> List[float]:
    """Generate 768d gemini-embedding-2 vector via configured primary provider with fallback."""
    prefer_openrouter = (settings.LLM_PROVIDER or "").strip().lower() == "openrouter"
    or_key = (os.getenv("OPENROUTER_API_KEY", "") or settings.OPENROUTER_API_KEY or "").strip()

    if prefer_openrouter and or_key:
        try:
            return _embed_via_openrouter(text)
        except Exception as e:
            print(f"Error generating embedding via OpenRouter primary: {e}")

    if _is_api_key_valid() and client is not None:
        try:
            response = client.models.embed_content(
                model="gemini-embedding-2",
                contents=text,
                config=types.EmbedContentConfig(output_dimensionality=768),
            )
            return response.embeddings[0].values
        except Exception as e:
            print(f"Error generating embedding via Gemini API (falling back to OpenRouter): {e}")

    if not prefer_openrouter:
        try:
            return _embed_via_openrouter(text)
        except Exception as e:
            print(f"Error generating embedding via OpenRouter fallback: {e}")

    return [0.0] * 768


def get_embedding(text: str) -> List[float]:
    """
    Generates a 768-dimensional vector embedding for the input document text
    using Google's gemini-embedding-2 with Matryoshka Representation Learning (MRL).
    """
    return _embed_gemini_2(text)


def get_query_embedding(text: str) -> List[float]:
    """
    Generates a 768-dimensional vector embedding optimized for query search.
    """
    return _embed_gemini_2(text)

def get_embeddings_batch(texts: List[str]) -> List[List[float]]:
    """
    Generates vector embeddings for a list of texts by iterating over them.
    Optimized for rate limit safety and free-tier reliability.
    """
    results = []
    for t in texts:
        results.append(get_embedding(t))
    return results

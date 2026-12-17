"""
Repairs all-zero [0.0]*768 or NULL embeddings in `child_documents` using batched
Gemini `gemini-embedding-2` calls without re-scraping or modifying parent documents.
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from sqlalchemy import text

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from google import genai
from google.genai import types
from app.config import settings
from app.db import SessionLocal


def _embed_openrouter_batch(api_key: str, texts: list[str], model: str = "google/gemini-embedding-2", retries: int = 6):
    url = "https://openrouter.ai/api/v1/embeddings"
    payload = json.dumps({"model": model, "input": texts, "dimensions": 768}).encode("utf-8")
    delay = 4.0
    for attempt in range(retries):
        req = urllib.request.Request(
            url,
            data=payload,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            items = sorted(data.get("data", []), key=lambda x: x.get("index", 0))
            if len(items) != len(texts):
                raise RuntimeError(f"OpenRouter embedding count mismatch: sent {len(texts)}, got {len(items)}")
            return [list(item["embedding"]) for item in items]
        except urllib.error.HTTPError as err:
            body = err.read().decode("utf-8", errors="ignore")
            if err.code in (401, 402):
                raise RuntimeError(f"OpenRouter auth/billing error ({err.code}): {body[:240]}")
            if attempt == retries - 1:
                raise RuntimeError(f"OpenRouter HTTP {err.code}: {body[:240]}")
            if err.code in (429, 500, 502, 503, 504):
                print(f"[OpenRouter {err.code} retry] sleeping {delay:.1f}s...", flush=True)
                time.sleep(delay)
                delay = min(45.0, delay * 1.8)
            else:
                raise RuntimeError(f"OpenRouter HTTP {err.code}: {body[:240]}")
        except Exception as err:
            if attempt == retries - 1:
                raise
            print(f"[OpenRouter transient retry] sleeping {delay:.1f}s ({err})...", flush=True)
            time.sleep(delay)
            delay = min(45.0, delay * 1.8)


def _embed_batch_with_retry(client: genai.Client, texts: list[str], retries: int = 6):
    contents = [types.Content(parts=[types.Part.from_text(text=t)]) for t in texts]
    delay = 5.0
    for attempt in range(retries):
        try:
            resp = client.models.embed_content(
                model="gemini-embedding-2",
                contents=contents,
                config=types.EmbedContentConfig(output_dimensionality=768),
            )
            if len(resp.embeddings) != len(texts):
                raise RuntimeError(
                    f"Embedding count mismatch: sent {len(texts)}, got {len(resp.embeddings)}"
                )
            return [list(e.values) for e in resp.embeddings]
        except Exception as err:
            msg = str(err)
            if "402" in msg or "prepayment credits are depleted" in msg.lower():
                raise RuntimeError(f"Billing/credit error (402): {msg[:240]}")
            if attempt == retries - 1:
                raise
            if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
                m = re.search(r"retryDelay['\":\s]+(\d+)s", msg)
                wait_s = int(m.group(1)) + 4 if m else min(65.0, delay * 2)
                if wait_s > 180:
                    raise RuntimeError(f"Quota cooldown too long ({wait_s}s); switch API key or retry later: {msg[:220]}")
                print(f"[Embed 429 cooldown] sleeping {wait_s}s...", flush=True)
                time.sleep(wait_s)
                delay = min(60.0, delay * 2)
            elif "503" in msg or "UNAVAILABLE" in msg or "Timeout" in msg:
                print(f"[Embed transient retry] sleeping {delay:.1f}s...", flush=True)
                time.sleep(delay)
                delay = min(60.0, delay * 2)
            else:
                raise


def backfill_zero_embeddings(
    batch_size: int = 50,
    limit_rows: int = 0,
    api_key_env: str = "GEMINI_API_KEY",
    sleep_secs: float = 0.25,
    provider: str = "auto",
    openrouter_model: str = "google/gemini-embedding-2",
):
    or_key = os.getenv("OPENROUTER_API_KEY", "").strip() or (settings.OPENROUTER_API_KEY or "").strip()
    if provider == "auto":
        provider = "openrouter" if or_key else "gemini"

    client = None
    if provider == "openrouter":
        if not or_key:
            raise RuntimeError("OPENROUTER_API_KEY is not configured.")
    else:
        api_key = os.getenv(api_key_env, "").strip() or (
            settings.GEMINI_API_KEY if api_key_env == "GEMINI_API_KEY" else ""
        )
        if not api_key or api_key == "your_gemini_api_key_here":
            raise RuntimeError(f"{api_key_env} is not configured.")
        client = genai.Client(api_key=api_key)

    db = SessionLocal()
    try:
        sql = """
            SELECT id, content
            FROM child_documents
            WHERE embedding IS NULL
               OR embedding = array_fill(0.0, ARRAY[768])::vector
            ORDER BY id
        """
        if limit_rows > 0:
            sql += f" LIMIT {int(limit_rows)}"
        rows = db.execute(text(sql)).fetchall()
        total = len(rows)
        label = f"openrouter:{openrouter_model}" if provider == "openrouter" else f"gemini:{api_key_env}"
        print(f"Found {total} zero/null embeddings to backfill using {label}.")

        updated = 0
        for i in range(0, total, batch_size):
            batch = rows[i : i + batch_size]
            texts = [(r.content or "")[:8000] or " " for r in batch]
            vectors = (
                _embed_openrouter_batch(or_key, texts, model=openrouter_model)
                if provider == "openrouter"
                else _embed_batch_with_retry(client, texts)
            )
            for row, vec in zip(batch, vectors):
                if len(vec) != 768:
                    raise RuntimeError(f"Expected 768 dims, got {len(vec)} for child row id={row.id}")
                if all(v == 0.0 for v in vec):
                    raise RuntimeError(f"Zero vector returned for child row id={row.id}")
                db.execute(
                    text("UPDATE child_documents SET embedding = CAST(:emb AS vector) WHERE id = :id"),
                    {"emb": vec, "id": row.id},
                )
            db.commit()
            updated += len(batch)
            print(f"Updated {updated}/{total} chunks...", flush=True)
            if sleep_secs > 0:
                time.sleep(sleep_secs)

        print(f"Backfill complete: {updated} rows updated.")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--batch-size", type=int, default=50)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--api-key-env", type=str, default="GEMINI_API_KEY")
    parser.add_argument("--sleep", type=float, default=0.1)
    parser.add_argument("--provider", type=str, default="auto", choices=["auto", "openrouter", "gemini"])
    parser.add_argument("--openrouter-model", type=str, default="google/gemini-embedding-2")
    args = parser.parse_args()
    backfill_zero_embeddings(
        batch_size=args.batch_size,
        limit_rows=args.limit,
        api_key_env=args.api_key_env,
        sleep_secs=args.sleep,
        provider=args.provider,
        openrouter_model=args.openrouter_model,
    )

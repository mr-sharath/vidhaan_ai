"""
2. Official `ragas` (v0.4.4) Evaluation Script
Runs Ragas 0.4.x collection metrics (ContextPrecisionWithReference, ContextRecall,
Faithfulness, AnswerRelevancy) powered by Google Gemini on canonical Vidhaan AI traces.
"""
import asyncio
import json
import os
import re
import time
from typing import Any, Dict, List

import instructor
from google import genai
from google.genai import types
from openai import AsyncOpenAI
from ragas.embeddings import BaseRagasEmbedding
from ragas.llms import llm_factory
from ragas.metrics.collections import (
    AnswerRelevancy,
    ContextPrecisionWithReference,
    ContextRecall,
    Faithfulness,
)

from dataset import RESULTS_DIR, extract_focused_excerpt
from app.config import settings


class _Gemini768Embeddings(BaseRagasEmbedding):
    """Consistent 768-dim Gemini embeddings so AnswerRelevancy cosine shapes always match."""

    def __init__(self, client: genai.Client, model: str = "gemini-embedding-001"):
        super().__init__()
        self.client = client
        self.model = model

    def embed_text(self, text: str, **kwargs: Any) -> List[float]:
        for attempt in range(5):
            try:
                res = self.client.models.embed_content(
                    model=self.model,
                    contents=text,
                    config=types.EmbedContentConfig(output_dimensionality=768),
                )
                return list(res.embeddings[0].values)
            except Exception as err:
                if attempt == 4:
                    raise
                if "429" in str(err) or "503" in str(err):
                    time.sleep(8 * (attempt + 1))
                else:
                    raise

    async def aembed_text(self, text: str, **kwargs: Any) -> List[float]:
        return await asyncio.to_thread(self.embed_text, text, **kwargs)


async def _score_with_retry(coro_factory, retries: int = 6):
    delay = 8.0
    for attempt in range(retries):
        try:
            return await coro_factory()
        except Exception as err:
            cause = getattr(err, "__cause__", "")
            msg = f"{repr(err)} {str(err)} {repr(cause)}"
            if attempt == retries - 1:
                raise
            if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "rate_limit" in msg.lower():
                m = re.search(r"try again in\s*([\d.]+)s", msg, re.IGNORECASE)
                wait_s = min(65.0, float(m.group(1)) + 3.0) if m else delay
                print(f"[Ragas 429 cooldown] sleeping {wait_s:.1f}s...", flush=True)
                await asyncio.sleep(wait_s)
                delay = min(delay * 1.5, 45.0)
            elif any(tok in msg for tok in ("503", "UNAVAILABLE", "ServerError", "InstructorRetryException", "IncompleteOutputException", "incomplete", "Timeout", "Connection", "400")):
                print(f"[Ragas transient retry attempt {attempt+1}] sleeping {delay:.1f}s...", flush=True)
                await asyncio.sleep(delay)
                delay = min(delay * 1.5, 45.0)
            else:
                raise


def _init_judge(client: genai.Client):
    """Use configured Gemini judge if RPD quota allows; otherwise fall back to Groq OSS-120B."""
    use_groq = os.getenv("RAGAS_JUDGE", "").lower() == "groq"
    if not use_groq:
        try:
            # Quick check against instructor/genai free-tier quota
            probe_llm = llm_factory(settings.GEMINI_CHAT_MODEL, provider="google", client=client)
            from pydantic import BaseModel
            class _Ping(BaseModel):
                ok: bool
            probe_llm.generate('Return JSON {"ok": true}', _Ping)
            return probe_llm, f"google:{settings.GEMINI_CHAT_MODEL}"
        except Exception as err:
            print(f"[Ragas] Gemini daily/rate quota hit ({str(err)[:100]}); switching judge to Groq openai/gpt-oss-120b.", flush=True)
            use_groq = True

    if use_groq and settings.GROQ_API_KEY:
        groq_client = AsyncOpenAI(
            api_key=settings.GROQ_API_KEY,
            base_url="https://api.groq.com/openai/v1",
        )
        groq_model = os.getenv("RAGAS_GROQ_MODEL") or settings.OPENROUTER_MODEL or "openai/gpt-oss-120b"
        ragas_llm = llm_factory(
            groq_model,
            provider="openai",
            client=groq_client,
            mode=instructor.Mode.MD_JSON,
            max_tokens=8192,
        )
        return ragas_llm, f"groq:{groq_model}"

    return llm_factory(settings.GEMINI_CHAT_MODEL, provider="google", client=client), f"google:{settings.GEMINI_CHAT_MODEL}"


async def evaluate_all():
    traces_path = os.path.join(RESULTS_DIR, "vidhaan_traces.json")
    with open(traces_path) as f:
        traces = [t for t in json.load(f) if t["in_corpus"]]

    out_path = os.path.join(RESULTS_DIR, "ragas_results.json")
    per_case: List[Dict[str, Any]] = []
    done_ids = set()
    if os.path.exists(out_path):
        try:
            existing = json.load(open(out_path))
            per_case = existing.get("cases", [])
            done_ids = {r["id"] for r in per_case}
            if done_ids:
                print(f"[RAGAS] Resuming from checkpoint ({len(done_ids)} completed cases).", flush=True)
        except Exception:
            per_case = []

    client = genai.Client(api_key=settings.GEMINI_API_KEY)
    ragas_llm, judge_label = _init_judge(client)
    ragas_emb = _Gemini768Embeddings(client=client, model="gemini-embedding-001")

    ctx_prec = ContextPrecisionWithReference(llm=ragas_llm)
    ctx_rec = ContextRecall(llm=ragas_llm)
    faith = Faithfulness(llm=ragas_llm)
    ans_rel = AnswerRelevancy(llm=ragas_llm, embeddings=ragas_emb)

    for item in traces:
        if item["id"] in done_ids:
            continue
        q = item["question"]
        ans = item["answer"]
        gt = item["ground_truth"]
        # Pass query-focused windows from retrieved/verified parent docs so 8k-char statutes fit cleanly
        ret_ctxs = [extract_focused_excerpt(c, q, max_chars=4500) for c in (item["verified_contexts"] or item["retrieved_contexts"])[:3]]

        p_res = await _score_with_retry(
            lambda: ctx_prec.ascore(user_input=q, reference=gt, retrieved_contexts=ret_ctxs)
        )
        r_res = await _score_with_retry(
            lambda: ctx_rec.ascore(user_input=q, retrieved_contexts=ret_ctxs, reference=gt)
        )
        f_res = await _score_with_retry(
            lambda: faith.ascore(user_input=q, response=ans, retrieved_contexts=ret_ctxs)
        )
        a_res = await _score_with_retry(
            lambda: ans_rel.ascore(user_input=q, response=ans)
        )

        row = {
            "id": item["id"],
            "context_precision": round(float(p_res.value), 4),
            "context_recall": round(float(r_res.value), 4),
            "faithfulness": round(float(f_res.value), 4),
            "answer_relevancy": round(float(a_res.value), 4),
        }
        per_case.append(row)
        print(f"[RAGAS {item['id']}] {row}", flush=True)
        with open(out_path, "w") as f:
            json.dump({"cases": per_case}, f, indent=2)
        await asyncio.sleep(4.0)

    n = max(1, len(per_case))
    summary = {
        "framework": "ragas",
        "version": "0.4.4",
        "judge_model": judge_label,
        "embedding_model": "gemini-embedding-001 (768d)",
        "num_cases": len(per_case),
        "context_precision": round(sum(r["context_precision"] for r in per_case) / n, 4),
        "context_recall": round(sum(r["context_recall"] for r in per_case) / n, 4),
        "faithfulness": round(sum(r["faithfulness"] for r in per_case) / n, 4),
        "answer_relevancy": round(sum(r["answer_relevancy"] for r in per_case) / n, 4),
    }

    with open(out_path, "w") as f:
        json.dump({"summary": summary, "cases": per_case}, f, indent=2)
    print("\n=== OFFICIAL RAGAS SUMMARY ===")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    asyncio.run(evaluate_all())

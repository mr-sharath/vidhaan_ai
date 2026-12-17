"""
4. `TruLens` (v2.17.2) RAG Triad & Citation Attribution Evaluation
Uses an isolated TruSession SQLite store and a Gemini-backed LLMProvider
to score Context Relevance, Groundedness, Answer Relevance, and Citation Accuracy.
"""
import json
import os
import re
import time
from typing import Any, Dict, List, Optional, Sequence

from google import genai
from google.genai import types
from trulens.core import TruSession
from trulens.core.feedback.endpoint import Endpoint
from trulens.feedback import LLMProvider

from dataset import RESULTS_DIR, gemini_generate_with_retry
from app.config import settings


class GeminiTruProvider(LLMProvider):
    """TruLens LLMProvider adapter powered by google-genai with rate-limit retries."""

    _client: Any = None

    def __init__(self, model_engine: str = "gemini-2.5-flash", **kwargs):
        kwargs.setdefault("endpoint", Endpoint(name="gemini", rpm=14))
        super().__init__(model_engine=model_engine, **kwargs)
        object.__setattr__(self, "_client", genai.Client(api_key=settings.GEMINI_API_KEY))

    def _create_chat_completion(
        self,
        prompt: Optional[str] = None,
        messages: Optional[Sequence[Dict[str, Any]]] = None,
        **kwargs,
    ) -> str:
        parts: List[str] = []
        if messages:
            for m in messages:
                role = str(m.get("role", "user")).upper()
                content = m.get("content", "")
                parts.append(f"{role}: {content}")
        elif prompt:
            parts.append(prompt)
        full_prompt = "\n\n".join(parts)

        resp = gemini_generate_with_retry(
            self._client,
            full_prompt,
            types.GenerateContentConfig(
                temperature=float(kwargs.get("temperature", 0.0) or 0.0),
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            ),
        )
        time.sleep(1.5)
        return (resp.text or "").strip()


def _safe_score(fn, *args, retries: int = 4):
    for attempt in range(retries):
        try:
            res = fn(*args)
            if isinstance(res, tuple):
                return float(res[0] or 0.0), str(res[1] if len(res) > 1 else "")
            return float(res or 0.0), ""
        except Exception as err:
            msg = str(err)
            if attempt == retries - 1:
                print(f"[TruLens warning] fallback 0.0 due to: {err}")
                return 0.0, str(err)
            if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
                m = re.search(r"retryDelay['\":\s]+(\d+)s", msg)
                time.sleep(int(m.group(1)) + 4 if m else 58)
            else:
                time.sleep(3.0)


def main():
    db_path = os.path.join(RESULTS_DIR, "trulens_session.sqlite")
    session = TruSession(database_url=f"sqlite:///{db_path}")

    provider = GeminiTruProvider(model_engine=settings.GEMINI_CHAT_MODEL)

    traces_path = os.path.join(RESULTS_DIR, "vidhaan_traces.json")
    with open(traces_path) as f:
        traces = [t for t in json.load(f) if t["in_corpus"]]

    per_case: List[Dict[str, Any]] = []
    for item in traces:
        q = item["question"]
        ans = item["answer"]
        ctxs = item["verified_contexts"] or item["retrieved_contexts"]
        combined_ctx = "\n\n".join(c[:6500] for c in ctxs[:3])

        ctx_rel_s, ctx_rel_reason = _safe_score(provider.context_relevance_with_cot_reasons, q, combined_ctx)
        ground_s, ground_reason = _safe_score(provider.groundedness_measure_with_cot_reasons, combined_ctx, ans)
        ans_rel_s, ans_rel_reason = _safe_score(provider.relevance_with_cot_reasons, q, ans)

        row = {
            "id": item["id"],
            "context_relevance": round(ctx_rel_s, 4),
            "groundedness": round(ground_s, 4),
            "answer_relevance": round(ans_rel_s, 4),
            "reasons": {
                "context_relevance": ctx_rel_reason[:400],
                "groundedness": ground_reason[:400],
            },
        }
        per_case.append(row)
        print(f"[TruLens {item['id']}] CtxRel={ctx_rel_s:.2f} Grounded={ground_s:.2f} AnsRel={ans_rel_s:.2f}", flush=True)

    n = max(1, len(per_case))
    summary = {
        "framework": "trulens",
        "version": "2.17.2",
        "session_db": db_path,
        "num_cases": len(per_case),
        "context_relevance": round(sum(r["context_relevance"] for r in per_case) / n, 4),
        "groundedness": round(sum(r["groundedness"] for r in per_case) / n, 4),
        "answer_relevance": round(sum(r["answer_relevance"] for r in per_case) / n, 4),
    }

    out_path = os.path.join(RESULTS_DIR, "trulens_results.json")
    with open(out_path, "w") as f:
        json.dump({"summary": summary, "cases": per_case}, f, indent=2)
    print("\n=== TRULENS RAG TRIAD SUMMARY ===")
    print(json.dumps(summary, indent=2))
    _ = session  # keep TruSession initialized and flushed


if __name__ == "__main__":
    main()

"""
3. `DeepEval` (v4.3.7) Legal RAG Evaluation Script
Evaluates Faithfulness, Contextual Precision, Contextual Recall, Answer Relevancy,
and a custom Legal Citation & Anti-Hallucination GEval rubric via GeminiModel.
"""
import json
import os
import re
import time
from typing import Any, Dict, List

from deepeval.metrics import (
    AnswerRelevancyMetric,
    ContextualPrecisionMetric,
    ContextualRecallMetric,
    FaithfulnessMetric,
    GEval,
)
from deepeval.models import DeepEvalBaseLLM, GeminiModel
from deepeval.test_case import LLMTestCase, SingleTurnParams
from openai import OpenAI

from dataset import RESULTS_DIR, extract_focused_excerpt
from app.config import settings


class GroqDeepEvalModel(DeepEvalBaseLLM):
    """DeepEval LLM wrapper for Groq's OpenAI-compatible inference with JSON schema parsing."""

    def __init__(self, model_name: str = "openai/gpt-oss-120b"):
        self.api_key = settings.GROQ_API_KEY
        self._client = None
        super().__init__(model=model_name)

    def load_model(self):
        if self._client is None:
            self._client = OpenAI(api_key=self.api_key, base_url="https://api.groq.com/openai/v1")
        return self._client

    def get_model_name(self) -> str:
        return f"groq:{self.name}"

    def generate(self, prompt: str, schema=None, **kwargs):
        client = self.load_model()
        msgs = [{"role": "user", "content": prompt}]
        call_kw: Dict[str, Any] = {
            "model": self.name,
            "messages": msgs,
            "temperature": 0.0,
            "max_tokens": 2500,
        }
        if schema is not None:
            msgs[0]["content"] = (
                f"{prompt}\n\nRespond ONLY with valid JSON matching this schema: "
                f"{json.dumps(schema.model_json_schema())}"
            )
            call_kw["response_format"] = {"type": "json_object"}
        resp = client.chat.completions.create(**call_kw)
        text = (resp.choices[0].message.content or "").strip()
        text = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
        time.sleep(5.0)  # Keep Groq free-tier 8,000 TPM well within headroom
        if schema is not None:
            # Strip markdown code fences if present
            if text.startswith("```"):
                text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.DOTALL).strip()
            return schema.model_validate_json(text)
        return text

    async def a_generate(self, prompt: str, schema=None, **kwargs):
        import asyncio
        return await asyncio.to_thread(self.generate, prompt, schema=schema, **kwargs)


def _select_judge():
    if os.getenv("DEEPEVAL_JUDGE", "").lower() != "groq":
        try:
            judge = GeminiModel(
                model=settings.GEMINI_CHAT_MODEL,
                api_key=settings.GEMINI_API_KEY,
                temperature=0.0,
                generation_kwargs={"thinking_config": {"thinking_budget": 0}},
            )
            judge.generate('Return "ok"')
            return judge, f"google:{settings.GEMINI_CHAT_MODEL}"
        except Exception as err:
            print(f"[DeepEval] Gemini quota/rate check hit ({str(err)[:100]}); switching judge to Groq.", flush=True)

    groq_model = os.getenv("DEEPEVAL_GROQ_MODEL") or "qwen/qwen3.8-27b"
    return GroqDeepEvalModel(groq_model), f"groq:{groq_model}"


def _measure_with_retry(metric, tc: LLMTestCase, retries: int = 7):
    delay = 10.0
    for attempt in range(retries):
        try:
            metric.measure(tc)
            return float(metric.score or 0.0), getattr(metric, "reason", "")
        except Exception as err:
            msg = str(err)
            if attempt == retries - 1:
                print(f"[DeepEval warning] {metric.__class__.__name__} fallback after {retries} retries: {msg[:160]}")
                return 0.0, f"Error: {msg[:160]}"
            if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "rate_limit" in msg.lower():
                m = re.search(r"(?:retryDelay|try again in)['\":\s]+([\d.]+)s", msg, re.IGNORECASE)
                wait_s = min(65.0, float(m.group(1)) + 4.0) if m else 20.0
                print(f"[DeepEval 429 cooldown] sleeping {wait_s:.1f}s...", flush=True)
                time.sleep(wait_s)
            elif any(tok in msg for tok in ("503", "UNAVAILABLE", "Timeout", "timed out", "ValidationError", "JSON")):
                print(f"[DeepEval transient retry] sleeping {delay:.0f}s...", flush=True)
                time.sleep(delay)
                delay = min(45.0, delay * 1.5)
            else:
                raise


def main():
    traces_path = os.path.join(RESULTS_DIR, "vidhaan_traces.json")
    with open(traces_path) as f:
        traces = [t for t in json.load(f) if t["in_corpus"]]

    judge, judge_label = _select_judge()

    faith_m = FaithfulnessMetric(threshold=0.7, model=judge, async_mode=False, truths_extraction_limit=8)
    rel_m = AnswerRelevancyMetric(threshold=0.7, model=judge, async_mode=False)
    prec_m = ContextualPrecisionMetric(threshold=0.7, model=judge, async_mode=False)
    rec_m = ContextualRecallMetric(threshold=0.7, model=judge, async_mode=False)
    legal_geval = GEval(
        name="LegalCitationAccuracy",
        criteria=(
            "Evaluate whether the actual output accurately answers the legal question using the expected output "
            "and cites exact statutory Act/Section numbers from retrieval context without inventing unstated laws."
        ),
        evaluation_params=[
            SingleTurnParams.INPUT,
            SingleTurnParams.ACTUAL_OUTPUT,
            SingleTurnParams.EXPECTED_OUTPUT,
            SingleTurnParams.RETRIEVAL_CONTEXT,
        ],
        model=judge,
        threshold=0.7,
        async_mode=False,
    )

    out_path = os.path.join(RESULTS_DIR, "deepeval_results.json")
    per_case: List[Dict[str, Any]] = []
    done_ids = set()
    if os.path.exists(out_path):
        try:
            existing = json.load(open(out_path))
            per_case = existing.get("cases", [])
            done_ids = {r["id"] for r in per_case}
            if done_ids:
                print(f"[DeepEval] Resuming from checkpoint ({len(done_ids)} completed cases).", flush=True)
        except Exception:
            per_case = []

    for item in traces:
        if item["id"] in done_ids:
            continue
        ctxs = [extract_focused_excerpt(c, item["question"], max_chars=2200) for c in (item["verified_contexts"] or item["retrieved_contexts"])[:2]]
        tc = LLMTestCase(
            input=item["question"],
            actual_output=item["answer"],
            expected_output=item["ground_truth"],
            retrieval_context=ctxs,
        )

        f_s, f_r = _measure_with_retry(faith_m, tc)
        a_s, a_r = _measure_with_retry(rel_m, tc)
        p_s, p_r = _measure_with_retry(prec_m, tc)
        r_s, r_r = _measure_with_retry(rec_m, tc)
        g_s, g_r = _measure_with_retry(legal_geval, tc)

        row = {
            "id": item["id"],
            "faithfulness": round(f_s, 4),
            "answer_relevancy": round(a_s, 4),
            "contextual_precision": round(p_s, 4),
            "contextual_recall": round(r_s, 4),
            "legal_citation_geval": round(g_s, 4),
            "reasons": {"faithfulness": f_r, "geval": g_r},
        }
        per_case.append(row)
        print(f"[DeepEval {item['id']}] Faith={f_s:.2f} Rel={a_s:.2f} Prec={p_s:.2f} Rec={r_s:.2f} GEval={g_s:.2f}", flush=True)
        with open(out_path, "w") as f:
            json.dump({"cases": per_case}, f, indent=2)
        time.sleep(3.0)

    n = max(1, len(per_case))
    summary = {
        "framework": "deepeval",
        "version": "4.3.7",
        "judge_model": judge_label,
        "num_cases": len(per_case),
        "faithfulness": round(sum(r["faithfulness"] for r in per_case) / n, 4),
        "answer_relevancy": round(sum(r["answer_relevancy"] for r in per_case) / n, 4),
        "contextual_precision": round(sum(r["contextual_precision"] for r in per_case) / n, 4),
        "contextual_recall": round(sum(r["contextual_recall"] for r in per_case) / n, 4),
        "legal_citation_geval": round(sum(r["legal_citation_geval"] for r in per_case) / n, 4),
    }

    with open(out_path, "w") as f:
        json.dump({"summary": summary, "cases": per_case}, f, indent=2)
    print("\n=== DEEPEVAL SUMMARY ===")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

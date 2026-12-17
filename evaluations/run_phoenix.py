"""
5. `Arize Phoenix Evals` (v5.0.0) Evaluation Script
Runs FaithfulnessEvaluator, HallucinationEvaluator, DocumentRelevanceEvaluator,
and CorrectnessEvaluator using Phoenix's native `google-genai` LLM adapter.
"""
import json
import os
import re
import time
from typing import Any, Dict, List

from phoenix.evals.llm import LLM
from phoenix.evals.metrics import (
    CorrectnessEvaluator,
    DocumentRelevanceEvaluator,
    FaithfulnessEvaluator,
    HallucinationEvaluator,
)

from dataset import RESULTS_DIR
from app.config import settings


def _eval_with_retry(evaluator, eval_input: Dict[str, Any], retries: int = 5):
    delay = 4.0
    for attempt in range(retries):
        try:
            scores = evaluator.evaluate(eval_input)
            sc = scores[0]
            return {
                "score": float(sc.score or 0.0),
                "label": sc.label,
                "explanation": (sc.explanation or "")[:400],
            }
        except Exception as err:
            msg = str(err)
            if attempt == retries - 1:
                return {"score": 0.0, "label": "error", "explanation": msg[:250]}
            if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
                m = re.search(r"retryDelay['\":\s]+(\d+)s", msg)
                wait_s = int(m.group(1)) + 4 if m else 58
                print(f"[Phoenix 429 cooldown] sleeping {wait_s}s...", flush=True)
                time.sleep(wait_s)
            else:
                time.sleep(delay)
                delay *= 2


def main():
    traces_path = os.path.join(RESULTS_DIR, "vidhaan_traces.json")
    with open(traces_path) as f:
        traces = [t for t in json.load(f) if t["in_corpus"]]

    llm = LLM(
        provider="google",
        model=settings.GEMINI_CHAT_MODEL,
        client="google-genai",
        initial_per_second_request_rate=0.2,
    )

    faith_ev = FaithfulnessEvaluator(llm=llm)
    halluc_ev = HallucinationEvaluator(llm=llm)
    doc_rel_ev = DocumentRelevanceEvaluator(llm=llm)
    correct_ev = CorrectnessEvaluator(llm=llm)

    per_case: List[Dict[str, Any]] = []
    for item in traces:
        q = item["question"]
        ans = item["answer"]
        ctxs = item["verified_contexts"] or item["retrieved_contexts"]
        joined_ctx = "\n\n---\n\n".join(c[:7000] for c in ctxs[:3])

        f_res = _eval_with_retry(faith_ev, {"input": q, "output": ans, "context": joined_ctx})
        h_res = _eval_with_retry(halluc_ev, {"input": q, "output": ans, "context": joined_ctx})
        d_res = _eval_with_retry(doc_rel_ev, {"input": q, "document_text": joined_ctx[:7000]})
        c_res = _eval_with_retry(correct_ev, {"input": q, "output": ans})

        # Note: in Phoenix, HallucinationEvaluator returns 1.0 for 'hallucinated' OR 0.0/label depending on version;
        # we log both raw score and label explicitly for unambiguous reporting!
        non_hallucinated = 1.0 if str(h_res["label"]).lower() in ("factual", "not hallucinated", "grounded") else (1.0 - h_res["score"] if h_res["label"] == "hallucinated" else h_res["score"])

        row = {
            "id": item["id"],
            "faithfulness": f_res,
            "hallucination": h_res,
            "factual_rate_derived": round(float(non_hallucinated), 4),
            "document_relevance": d_res,
            "correctness": c_res,
        }
        per_case.append(row)
        print(
            f"[Phoenix {item['id']}] Faith={f_res['label']}({f_res['score']}) "
            f"Halluc={h_res['label']}({h_res['score']}) DocRel={d_res['label']}({d_res['score']}) "
            f"Correct={c_res['label']}({c_res['score']})",
            flush=True,
        )

    n = max(1, len(per_case))
    summary = {
        "framework": "arize-phoenix-evals",
        "version": "5.0.0",
        "num_cases": len(per_case),
        "faithfulness_rate": round(sum(r["faithfulness"]["score"] for r in per_case) / n, 4),
        "non_hallucination_rate": round(sum(r["factual_rate_derived"] for r in per_case) / n, 4),
        "document_relevance_rate": round(sum(r["document_relevance"]["score"] for r in per_case) / n, 4),
        "correctness_rate": round(sum(r["correctness"]["score"] for r in per_case) / n, 4),
    }

    out_path = os.path.join(RESULTS_DIR, "phoenix_results.json")
    with open(out_path, "w") as f:
        json.dump({"summary": summary, "cases": per_case}, f, indent=2)
    print("\n=== ARIZE PHOENIX SUMMARY ===")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

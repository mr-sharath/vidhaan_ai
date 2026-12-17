"""
Collects canonical retrieval runs (4 architectures) + verified generated traces
once and writes them to `evaluations/results/vidhaan_traces.json` so all evaluation
frameworks (ranx, RAGAS, DeepEval, TruLens, Arize Phoenix, Promptfoo, Langfuse)
score the exact same deterministic outputs apples-to-apples.
"""
import json
import os
import time
from typing import Any, Dict, List

from sqlalchemy import text
from google import genai
from google.genai import types

from dataset import EVAL_DATASET, RESULTS_DIR, gemini_generate_with_retry
from app.config import settings
from app.db import SessionLocal
from app.search import dense_search, hybrid_search_rrf, sparse_search
from app.rag_guardrails import build_grounded_system_prompt, grade_retrieved_context


def _dedupe_parent_ranking(chunk_hits: List[Dict[str, Any]], limit: int = 10) -> List[Dict[str, Any]]:
    seen = set()
    ranked = []
    for h in chunk_hits:
        pid = h["parent_id"]
        if pid not in seen:
            seen.add(pid)
            ranked.append({"parent_id": pid, "score": float(h.get("score", 0.0))})
            if len(ranked) >= limit:
                break
    return ranked


def _legacy_sparse_search(db, query_text: str, limit: int = 40) -> List[Dict[str, Any]]:
    """Reproduces the pre-tuning baseline FTS search (strict websearch_to_tsquery)."""
    sql = text("""
        SELECT id, parent_id, content, ts_rank(fts_tokens, websearch_to_tsquery('english', :q)) AS score
        FROM child_documents
        WHERE fts_tokens @@ websearch_to_tsquery('english', :q)
        ORDER BY score DESC
        LIMIT :limit;
    """)
    try:
        rows = db.execute(sql, {"q": query_text, "limit": limit}).fetchall()
        return [{"child_id": str(r.id), "parent_id": str(r.parent_id), "content": r.content, "score": float(r.score or 0.0)} for r in rows]
    except Exception:
        db.rollback()
        return []


def _baseline_hybrid_rrf(db, query_text: str, limit: int = 6, k: int = 60) -> List[Dict[str, Any]]:
    """Reproduces the pre-tuning baseline RRF (no OR query expansion, no metadata boost, no FlashRank)."""
    dense_res = dense_search(db, query_text, limit=40)
    sparse_res = _legacy_sparse_search(db, query_text, limit=40)
    scores: Dict[str, float] = {}
    for engine_res in (dense_res, sparse_res):
        seen = set()
        for rank, hit in enumerate(engine_res, start=1):
            pid = hit["parent_id"]
            if pid not in seen:
                scores[pid] = scores.get(pid, 0.0) + (1.0 / (k + rank))
                seen.add(pid)
    sorted_pids = sorted(scores.items(), key=lambda x: x[1], reverse=True)[:limit]
    return [{"parent_id": pid, "score": sc} for pid, sc in sorted_pids]


def main():
    db = SessionLocal()
    client = genai.Client(api_key=settings.GEMINI_API_KEY)
    traces: List[Dict[str, Any]] = []

    try:
        for item in EVAL_DATASET:
            qid = item["id"]
            q = item["question"]

            # 1. Ablation runs for ranx IR benchmarking (top-6 each)
            dense_hits = _dedupe_parent_ranking(dense_search(db, q, limit=40), limit=6)
            sparse_hits = _dedupe_parent_ranking(sparse_search(db, q, limit=40), limit=6)
            baseline_rrf_hits = _baseline_hybrid_rrf(db, q, limit=6)

            t0 = time.time()
            tuned_candidates = hybrid_search_rrf(db, q, limit=6)
            retrieval_ms = int((time.time() - t0) * 1000)

            t1 = time.time()
            assessment = grade_retrieved_context(q, tuned_candidates, [])
            verified_sources = [
                tuned_candidates[i - 1]
                for i in assessment.relevant_source_indices
                if 1 <= i <= len(tuned_candidates)
            ]
            grader_ms = int((time.time() - t1) * 1000)

            sys_prompt = build_grounded_system_prompt(
                assessment=assessment,
                verified_sources=verified_sources,
                verified_vault_chunks=[],
                custom_kb_name=None,
                has_selected_kb=False,
                augmented_mode=True,
            )

            t2 = time.time()
            resp = gemini_generate_with_retry(
                client,
                q,
                types.GenerateContentConfig(
                    system_instruction=sys_prompt,
                    temperature=0.1,
                    max_output_tokens=900,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            answer = (resp.text or "").strip()
            gen_ms = int((time.time() - t2) * 1000)

            # Use retrieved tuned candidates when evaluating retrieval context, and verified contexts for generation
            retrieved_contexts = [
                f"{s['act_title']} ({s['section_title']}):\n{s['content']}"
                for s in tuned_candidates
            ]
            verified_contexts = [
                f"{s['act_title']} ({s['section_title']}):\n{s['content']}"
                for s in verified_sources
            ]

            traces.append({
                "id": qid,
                "category": item["category"],
                "in_corpus": item["in_corpus"],
                "question": q,
                "ground_truth": item["ground_truth"],
                "expected_parent_ids": item["expected_parent_ids"],
                "runs": {
                    "dense_only": dense_hits,
                    "sparse_only": sparse_hits,
                    "baseline_hybrid_rrf": baseline_rrf_hits,
                    "tuned_hybrid_flashrank": [
                        {
                            "parent_id": c["parent_id"],
                            "score": float(c.get("rerank_score", c.get("rrf_score", 0.0))),
                            "act_title": c["act_title"],
                            "section_title": c["section_title"],
                        }
                        for c in tuned_candidates
                    ],
                },
                "grounding_mode": assessment.grounding_mode,
                "grounding_reason": assessment.grounding_reason,
                "verified_citations": assessment.verified_citations,
                "retrieved_contexts": retrieved_contexts,
                "verified_contexts": verified_contexts,
                "answer": answer,
                "timings_ms": {
                    "retrieval": retrieval_ms,
                    "grader": grader_ms,
                    "generation": gen_ms,
                },
            })
            print(
                f"[{qid}] Mode={assessment.grounding_mode} | "
                f"Dense={len(dense_hits)} Sparse={len(sparse_hits)} TunedTop1={tuned_candidates[0]['act_title'] if tuned_candidates else 'None'} | "
                f"{retrieval_ms}+{grader_ms}+{gen_ms}ms",
                flush=True,
            )
            time.sleep(2.0)

        out_path = os.path.join(RESULTS_DIR, "vidhaan_traces.json")
        with open(out_path, "w") as f:
            json.dump(traces, f, indent=2)
        print(f"\nSaved {len(traces)} canonical traces to {out_path}")
    finally:
        db.close()


if __name__ == "__main__":
    main()

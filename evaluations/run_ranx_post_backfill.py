"""
Post-backfill `ranx` retrieval verification after repairing all 4,230 zeroed child vectors
with `gemini-embedding-2` (768d) and adding OpenRouter query-embedding fallback.
"""
import json
import os
import sys
from ranx import Qrels, Run, compare, evaluate

from dataset import EVAL_DATASET, RESULTS_DIR
from collect_runs import _baseline_hybrid_rrf, _dedupe_parent_ranking
from app.db import SessionLocal
from app.search import dense_search, hybrid_search_rrf, sparse_search


def main():
    db = SessionLocal()
    qrels_dict = {}
    runs_dicts = {
        "dense_only_post_backfill": {},
        "sparse_only": {},
        "baseline_hybrid_rrf": {},
        "tuned_hybrid_flashrank": {},
    }
    q6_check = {}

    try:
        for item in EVAL_DATASET:
            if not item["in_corpus"]:
                continue
            qid = item["id"]
            q = item["question"]
            qrels_dict[qid] = {pid: 1 for pid in item["expected_parent_ids"]}

            raw_runs = {
                "dense_only_post_backfill": _dedupe_parent_ranking(dense_search(db, q, limit=25), limit=6),
                "sparse_only": _dedupe_parent_ranking(sparse_search(db, q, limit=25), limit=6),
                "baseline_hybrid_rrf": _dedupe_parent_ranking(_baseline_hybrid_rrf(db, q, limit=6), limit=6),
                "tuned_hybrid_flashrank": _dedupe_parent_ranking(hybrid_search_rrf(db, q, limit=6), limit=6),
            }
            for rname, hits in raw_runs.items():
                runs_dicts[rname][qid] = {
                    h["parent_id"]: float(len(hits) - i) + max(0.0, float(h.get("score", 0.0))) * 0.01
                    for i, h in enumerate(hits)
                    if h.get("parent_id")
                }

            if qid == "Q6_semantic_women_children":
                q6_check = {
                    "expected_parent_ids": item["expected_parent_ids"],
                    "dense_rank1_hit": raw_runs["dense_only_post_backfill"][0]["parent_id"] in item["expected_parent_ids"]
                    if raw_runs["dense_only_post_backfill"] else False,
                    "hybrid_rank1_hit": raw_runs["tuned_hybrid_flashrank"][0]["parent_id"] in item["expected_parent_ids"]
                    if raw_runs["tuned_hybrid_flashrank"] else False,
                }
    finally:
        db.close()

    qrels = Qrels(qrels_dict)
    metrics = ["hit_rate@1", "hit_rate@3", "hit_rate@6", "mrr@6", "ndcg@6", "map@6", "recall@6"]
    ranx_runs = {name: Run(d, name=name) for name, d in runs_dicts.items()}

    summary = {
        name: {k: round(float(v), 4) for k, v in evaluate(qrels, r, metrics).items()}
        for name, r in ranx_runs.items()
    }
    comp = compare(
        qrels=qrels,
        runs=list(ranx_runs.values()),
        metrics=["hit_rate@1", "hit_rate@6", "mrr@6", "ndcg@6"],
        max_p=0.05,
        stat_test="student",
    )

    out = {
        "framework": "ranx",
        "version": "0.3.21",
        "stage": "post_backfill_5233_valid_vectors",
        "num_queries": len(qrels_dict),
        "models": summary,
        "q6_article_15_recovery": q6_check,
        "comparison_table": str(comp),
    }
    out_path = os.path.join(RESULTS_DIR, "ranx_post_backfill.json")
    with open(out_path, "w") as f:
        json.dump(out, f, indent=2)
    print(comp)
    print("Q6 recovery:", q6_check)
    print("Saved:", out_path)


if __name__ == "__main__":
    main()

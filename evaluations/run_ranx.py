"""
1. `ranx` (v0.3.21) Deterministic Information Retrieval Evaluation & Paired Comparison
Evaluates 4 retrieval architectures (Zero LLM cost):
  - Dense-Only (pgvector cosine)
  - Sparse-Only (relaxed OR FTS ts_rank_cd)
  - Baseline Hybrid RRF (pre-tuning websearch_to_tsquery + dense)
  - Tuned Hybrid + Metadata + FlashRank Cross-Encoder
"""
import json
import os
from ranx import Qrels, Run, compare, evaluate

from dataset import RESULTS_DIR


def main():
    traces_path = os.path.join(RESULTS_DIR, "vidhaan_traces.json")
    with open(traces_path) as f:
        traces = json.load(f)

    in_corpus = [t for t in traces if t["in_corpus"]]

    qrels_dict = {}
    runs_dicts = {
        "dense_only": {},
        "sparse_only": {},
        "baseline_hybrid_rrf": {},
        "tuned_hybrid_flashrank": {},
    }

    for t in in_corpus:
        qid = t["id"]
        qrels_dict[qid] = {pid: 1 for pid in t["expected_parent_ids"]}
        for run_name in runs_dicts:
            hits = t["runs"][run_name]
            # ranx expects non-zero unique descending scores per query
            q_scores = {}
            for idx, h in enumerate(hits):
                pid = h["parent_id"]
                if pid not in q_scores:
                    q_scores[pid] = float(len(hits) - idx) + max(0.0, float(h.get("score", 0.0))) * 0.01
            runs_dicts[run_name][qid] = q_scores

    qrels = Qrels(qrels_dict)
    metrics = ["hit_rate@1", "hit_rate@3", "hit_rate@6", "mrr@6", "ndcg@6", "map@6", "recall@6"]

    ranx_runs = {name: Run(d, name=name) for name, d in runs_dicts.items()}

    report_summary = {}
    for name, r in ranx_runs.items():
        scores = evaluate(qrels, r, metrics)
        report_summary[name] = {k: round(float(v), 4) for k, v in scores.items()}

    # Statistical paired comparison report
    comp = compare(
        qrels=qrels,
        runs=list(ranx_runs.values()),
        metrics=["hit_rate@1", "hit_rate@6", "mrr@6", "ndcg@6"],
        max_p=0.05,
        stat_test="student",
    )

    print("=== RANX DETERMINISTIC IR COMPARISON ===")
    print(comp)

    out_path = os.path.join(RESULTS_DIR, "ranx_results.json")
    with open(out_path, "w") as f:
        json.dump(
            {
                "framework": "ranx",
                "version": "0.3.21",
                "num_queries": len(in_corpus),
                "models": report_summary,
                "comparison_table": str(comp),
            },
            f,
            indent=2,
        )
    print(f"Saved ranx metrics to {out_path}")


if __name__ == "__main__":
    main()

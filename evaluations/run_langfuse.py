"""
6. `Langfuse` (v5.3.0) Dataset & Trace Observability Runner
Uploads Vidhaan AI's canonical 12-case benchmark dataset, logs full traces,
and attaches evaluation scores when LANGFUSE_PUBLIC_KEY & LANGFUSE_SECRET_KEY are set.
"""
import json
import os
from dataset import RESULTS_DIR


def main():
    pub = os.getenv("LANGFUSE_PUBLIC_KEY", "").strip()
    sec = os.getenv("LANGFUSE_SECRET_KEY", "").strip()
    host = os.getenv("LANGFUSE_BASE_URL") or os.getenv("LANGFUSE_HOST") or "https://cloud.langfuse.com"

    traces_path = os.path.join(RESULTS_DIR, "vidhaan_traces.json")
    with open(traces_path) as f:
        traces = json.load(f)

    out_path = os.path.join(RESULTS_DIR, "langfuse_results.json")

    if not pub or not sec:
        msg = {
            "framework": "langfuse",
            "version": "5.3.0",
            "status": "awaiting_credentials",
            "host": host,
            "instructions": (
                "Sign up for free at https://cloud.langfuse.com (or us.cloud.langfuse.com), "
                "create a Project -> Settings -> API Keys, and export LANGFUSE_PUBLIC_KEY, "
                "LANGFUSE_SECRET_KEY, and LANGFUSE_HOST (optional), then re-run `python run_langfuse.py`."
            ),
            "ready_traces_count": len(traces),
        }
        with open(out_path, "w") as f:
            json.dump(msg, f, indent=2)
        print(json.dumps(msg, indent=2))
        return

    from langfuse import Langfuse

    lf = Langfuse(
        public_key=pub,
        secret_key=sec,
        base_url=host,
        environment="evaluation",
        release="0.3.2",
    )
    auth_ok = lf.auth_check()
    if not auth_ok:
        raise RuntimeError(f"Langfuse auth_check failed for host={host}. Verify LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY.")

    # Load cross-framework per-case scores so Langfuse trace dashboard shows unified evaluations
    def _load_map(fname: str):
        p = os.path.join(RESULTS_DIR, fname)
        if not os.path.exists(p):
            return {}
        data = json.load(open(p))
        return {c["id"]: c for c in data.get("cases", [])}

    ragas_map = _load_map("ragas_results.json")
    deepeval_map = _load_map("deepeval_results.json")
    trulens_map = _load_map("trulens_results.json")
    phoenix_map = _load_map("phoenix_results.json")

    dataset_name = "vidhaan-ai-legal-rag-v0.3.2"
    try:
        lf.create_dataset(name=dataset_name, description="Vidhaan AI 12-case Indian statutory + OOS RAG benchmark")
    except Exception:
        pass

    logged = 0
    trace_urls = []
    for item in traces:
        cid = item["id"]
        try:
            lf.create_dataset_item(
                dataset_name=dataset_name,
                input={"question": item["question"], "category": item["category"]},
                expected_output={"ground_truth": item["ground_truth"]},
                metadata={"in_corpus": item["in_corpus"], "expected_parent_ids": item["expected_parent_ids"]},
            )
        except Exception:
            pass

        with lf.start_as_current_observation(
            name=f"vidhaan-rag-{cid}",
            as_type="chain",
            input={"question": item["question"], "category": item["category"], "in_corpus": item["in_corpus"]},
            output={"answer": item["answer"], "grounding_mode": item["grounding_mode"], "verified_citations": item["verified_citations"]},
            metadata={
                "grounding_mode": item["grounding_mode"],
                "verified_citations": item["verified_citations"],
                "timings_ms": item["timings_ms"],
            },
        ) as root:
            with root.start_as_current_observation(
                name="hybrid-flashrank-retriever",
                as_type="retriever",
                input={"query": item["question"]},
                output={"retrieved_parent_ids": item.get("retrieved_parent_ids", []), "num_contexts": len(item.get("retrieved_contexts", []))},
                metadata={"latency_ms": item["timings_ms"].get("retrieval")},
            ):
                pass

            with root.start_as_current_observation(
                name="pydantic-retrieval-grader",
                as_type="guardrail",
                input={"candidate_parents": len(item.get("retrieved_contexts", []))},
                output={"verified_parents": len(item.get("verified_contexts", [])), "grounding_mode": item["grounding_mode"]},
                metadata={"latency_ms": item["timings_ms"].get("grader")},
            ):
                pass

            with root.start_as_current_observation(
                name="gemini-grounded-synthesis",
                as_type="generation",
                model="gemini-2.5-flash",
                input={"question": item["question"], "verified_contexts_count": len(item.get("verified_contexts", []))},
                output=item["answer"],
                metadata={"latency_ms": item["timings_ms"].get("generation")},
            ):
                pass

            guard_score = 1.0 if (len(item["verified_contexts"]) > 0 if item["in_corpus"] else item["grounding_mode"] == "parametric_fallback") else 0.0
            lf.score_current_trace(
                name="has_verified_sources" if item["in_corpus"] else "oos_abstention",
                value=guard_score,
            )

            if cid in ragas_map:
                lf.score_current_trace(name="ragas_faithfulness", value=float(ragas_map[cid]["faithfulness"]))
                lf.score_current_trace(name="ragas_context_precision", value=float(ragas_map[cid]["context_precision"]))
            if cid in deepeval_map:
                lf.score_current_trace(name="deepeval_faithfulness", value=float(deepeval_map[cid]["faithfulness"]))
                lf.score_current_trace(name="deepeval_legal_geval", value=float(deepeval_map[cid]["legal_citation_geval"]))
            if cid in trulens_map:
                lf.score_current_trace(name="trulens_groundedness", value=float(trulens_map[cid]["groundedness"]))
                lf.score_current_trace(name="trulens_context_relevance", value=float(trulens_map[cid]["context_relevance"]))
            if cid in phoenix_map:
                lf.score_current_trace(name="phoenix_correctness", value=float(phoenix_map[cid]["correctness"]["score"]))
                lf.score_current_trace(name="phoenix_faithfulness", value=float(phoenix_map[cid]["faithfulness"]["score"]))

            t_url = lf.get_trace_url()
            if t_url:
                trace_urls.append({"id": cid, "url": t_url})
            logged += 1

    lf.flush()
    res = {
        "framework": "langfuse",
        "version": "5.3.0",
        "status": "uploaded",
        "auth_verified": bool(auth_ok),
        "host": host,
        "dataset_name": dataset_name,
        "traces_logged": logged,
        "sample_trace_url": trace_urls[0]["url"] if trace_urls else None,
        "trace_urls": trace_urls,
    }
    with open(out_path, "w") as f:
        json.dump(res, f, indent=2)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()

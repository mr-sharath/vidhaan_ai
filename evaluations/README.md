# Vidhaan AI — Isolated Multi-Framework RAG Evaluation Suite

This directory is **100% isolated** from the production `backend/` and `frontend/` runtime dependencies so you can benchmark, compare, and inspect RAG quality across 7 evaluation frameworks — or remove the entire suite cleanly at any time (`rm -rf evaluations/`).

## Frameworks Included

1. **`ranx` (`0.3.21`)** — Deterministic IR metrics & paired significance tests (`Hit@1`, `Hit@3`, `Hit@6`, `MRR@6`, `NDCG@6`, `MAP@6`) across Dense-only, Sparse-only, Baseline RRF, and Tuned Hybrid + FlashRank.
2. **`RAGAS` (`0.4.4`)** — Official collections metrics (`ContextPrecisionWithReference`, `ContextRecall`, `Faithfulness`, `AnswerRelevancy`).
3. **`DeepEval` (`4.3.7`)** — Unit-testable RAG metrics + custom domain `GEval` (`LegalCitationAccuracy`).
4. **`TruLens` (`2.17.2`)** — RAG Triad (`Context Relevance`, `Groundedness`, `Answer Relevance`) with span-level evidence stored in local SQLite (`results/trulens_session.sqlite`).
5. **`Arize Phoenix Evals` (`5.0.0`)** — LLM-as-Judge template evaluations (`Faithfulness`, `Hallucination`, `Document Relevance`, `Correctness`).
6. **`Promptfoo` (`0.128.0`)** — Deterministic CI/CD assertions (statutory citation regex, forbidden leakage terms, out-of-scope abstention, and prompt-injection defense).
7. **`Langfuse` (`5.3.0`)** — Trace & dataset observability runner (uploads to Langfuse Cloud once `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are set).

## Quick Execution

```bash
export SSL_CERT_FILE=$(./.venv/bin/python3 -c "import certifi; print(certifi.where())")

# 1. Capture live traces from Vidhaan AI backend pipeline
./.venv/bin/python3 collect_runs.py

# 2. Run individual framework evaluations
./.venv/bin/python3 run_ranx.py
./.venv/bin/python3 run_ragas.py
./.venv/bin/python3 run_deepeval.py
./.venv/bin/python3 run_trulens.py
./.venv/bin/python3 run_phoenix.py
PATH="/Users/sharathreddy/Downloads/Projects/vidhaan_ai/backend/.venv/bin:$PATH" \
  ./node_modules/.bin/promptfoo eval -c promptfoo/promptfooconfig.yaml -o results/promptfoo_results.json

# 3. Optional Langfuse Cloud upload (after signup at https://cloud.langfuse.com)
export LANGFUSE_PUBLIC_KEY="pk-lf-..."
export LANGFUSE_SECRET_KEY="sk-lf-..."
./.venv/bin/python3 run_langfuse.py

# 4. Compile unified comparison JSON & CSV
./.venv/bin/python3 compile_comparison.py
```

## Cleanup

To completely remove all evaluation libraries, virtual environment, Node packages, traces, and reports without touching Vidhaan AI:

```bash
rm -rf evaluations/
```

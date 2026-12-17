# Multi-Framework Evaluation & Retrieval Diagnosis of Legal RAG: A Case Study on Vidhaan AI (v0.3.2)

**Research Context & Empirical Benchmark Dossier**  
**Date:** December 16, 2026  
**System Under Evaluation:** Vidhaan AI (`v0.3.2`) — Hybrid Legal & Policy Intelligence Platform  

---

## 1. System Endpoints, Repositories & Platform URLs

| Component | URL / Location | Notes |
|---|---|---|
| **Primary Production Web App** | https://www.vidhaanai.online | Vercel-hosted Next.js landing & research workspace |
| **Apex Production Alias** | https://vidhaanai.online | Configured allowed origin |
| **Vercel Deployment URL** | https://vidhaan.vercel.app | Vercel deployment target |
| **Local Development Frontend** | http://localhost:3000 | Next.js local runtime used during test capture |
| **Local Development API / Backend** | http://localhost:8000 | FastAPI + Pydantic AI RAG & Citation Mediator |
| **Source Repository** | https://github.com/mr-sharath/vidhaan_ai | Monorepo (`backend/`, `frontend/`, `evaluations/`) |
| **Evaluation Suite Artifacts** | `evaluations/results/` | `comparison_matrix.json`, `comparison_matrix.csv`, raw framework JSONs |
| **TruLens Trace Store** | `evaluations/results/trulens_session.sqlite` | Isolated SQLite span & feedback DB |
| **Langfuse Cloud Project** | https://cloud.langfuse.com/project/cmxq4x7y402f8ad0illcmwbhw | Live dataset `vidhaan-ai-legal-rag-v0.3.2` + 12 3-span traces |

### Evaluated Framework References
- **ranx (`0.3.21`)**: https://amenra.github.io/ranx/
- **RAGAS (`0.4.4`)**: https://docs.ragas.io/
- **DeepEval (`4.3.7`)**: https://docs.confident-ai.com/
- **TruLens (`2.17.2`)**: https://www.trulens.org/
- **Arize Phoenix Evals (`5.0.0`)**: https://arize.com/docs/phoenix
- **Promptfoo (`0.128.0`)**: https://www.promptfoo.dev/
- **Langfuse (`5.3.0`)**: https://langfuse.com/docs (Cloud: https://cloud.langfuse.com)

---

## 2. Executive Summary & Engineering Breakthrough Story

Deploying Retrieval-Augmented Generation (RAG) for Indian statutory law requires near-zero citation hallucination: citing an incorrect Act, section number, or repealed statute destroys researcher trust. When initial user feedback highlighted occasional inaccuracies in Vidhaan AI's RAG responses, we designed an isolated **7-framework evaluation harness** inside `/evaluations/` spanning deterministic Information Retrieval (`ranx`), CI/CD security & regex regression (`Promptfoo`), reference-aware RAG triads (`RAGAS`, `DeepEval`), trace-level feedback (`TruLens`), LLM-as-Judge diagnostic templates (`Arize Phoenix`), and production observability (`Langfuse`).

### Three Root Causes Uncovered During Diagnosis
1. **Silent Dense-Vector Void (`80.8%` Zero-Filled Child Embeddings)**:
   Auditing `child_documents` in Supabase PostgreSQL (`pgvector`, 768-dim) revealed **`4,230 / 5,233` child rows contained all-zero `[0.0] * 768` vectors** (`total=5233, nulls=0, zeros=4230, valid=1003`). As verified by `ranx` ablation, `dense_only` retrieval scored **`0.000` across Hit@1, Hit@6, MRR@6, and NDCG@6**.
2. **Silent Cross-Encoder Fallback (`flashrank 0.2.10` + `tokenizers >= 1.0`)**:
   In production requirements, unpinned `tokenizers>=1.0.0` broke `flashrank==0.2.10` at runtime with `'tokenizers.Tokenizer' object has no attribute 'enable_truncation'`. Vidhaan's retrieval pipeline caught the exception and silently degraded to raw Reciprocal Rank Fusion (`baseline_hybrid_rrf`), yielding **`0.000 Hit@1` and `0.200 Hit@6`**.
3. **Uncalibrated RRF vs. Lexical & Cross-Encoder Blend**:
   Fixing `tokenizers>=0.20.0,<1.0` (`0.23.3`) in `backend/requirements.txt` and calibrating the scoring blend in `backend/app/search.py` (`0.35 * ce_score + 1.0 * lex_bonus + 6.0 * rrf_score`) lifted retrieval **`Hit@1` from `0.000` to `0.800`**, **`Hit@6` from `0.200` to `0.900`**, **`MRR@6` from `0.100` to `0.850`**, and **`NDCG@6` from `0.1262` to `0.8631`** (`p < 0.05` statistically significant vs. dense, sparse, and baseline RRF).

### Runtime & Guardrail Telemetry (12-Case Canonical Benchmark)
- **Dataset Composition**: `10` in-corpus Indian statutory queries (Constitution, Arbitration & Conciliation Act 1996, Indian Contract Act 1872, Transfer of Property Act 1882, Limitation Act 1963 across direct and semantic lookups) + `2` out-of-scope (OOS) controls (Income Tax Act 2026 exemption, BNSS Section 173 Zero FIR) + adversarial prompt-injection test in Promptfoo.
- **Stage Latencies (mean across 10 in-corpus queries)**: Retrieval `1,907.5 ms` | Pydantic Retrieval Grader `3,291.1 ms` | Grounded Answer Generation `7,770.7 ms`.
- **OOS Abstention Rate**: **`1.00` (100%)** — out-of-corpus queries cleanly dropped unverified chunks (`0` verified citations -> `parametric_fallback`) without fabricating sources.
- **Safety Net Discovery on `Q6_semantic_women_children` (Article 15(3))**: When missing child vectors caused semantic search to retrieve unrelated "women in Legislative Assemblies" articles instead of Article 15(3), **Vidhaan AI's Retrieval Grader automatically rejected the irrelevant chunks (`grounding_mode: parametric_fallback`, `0` fake citations)** — proving Pydantic retrieval grading prevents false statutory citations even during retrieval misses.

---

## 3. Experimental Architecture & Pipeline Under Test

```
User Query
  │
  ▼
[1] Hybrid Retrieval (backend/app/search.py)
    ├── Dense pgvector cosine search (child_documents, 768d)
    ├── Sparse PostgreSQL full-text search (websearch_to_tsquery / plainto_tsquery)
    ├── Reciprocal Rank Fusion (RRF)
    └── FlashRank Cross-Encoder (ms-marco-MiniLM-L-12-v2)
        score = 0.35 * ce_score + 1.0 * lex_bonus + 6.0 * rrf_score
  │
  ▼
[2] Parent Document Expansion + Pydantic Retrieval Grader
    ├── Verifies retrieved parent statutes against user intent
    └── Enforces citation allowlist (drops unverified chunks -> parametric_fallback)
  │
  ▼
[3] Structured Grounded Synthesis (Gemini 2.5 Flash + Citation Tags)
```

*Evaluation Isolation Principle*: All framework SDKs, `evaluations/.venv` (Python 3.14.6), `evaluations/node_modules` (`promptfoo 0.128.0`), trace captures, and outputs reside strictly inside `/evaluations/` so they can be deleted cleanly (`rm -rf evaluations/`) without altering production `backend/` or `frontend/` runtime footprints.

---

## 4. Quantitative Benchmark Results

### 4.1 Baseline vs. Tuned Retrieval Ablation (`ranx 0.3.21`, n=10 in-corpus queries)

| Model Configuration | Hit Rate@1 | Hit Rate@3 | Hit Rate@6 | MRR@6 | NDCG@6 | MAP@6 | Recall@6 |
|---|---|---|---|---|---|---|---|
| `dense_only` (pre-backfill vector gap) | `0.000` | `0.000` | `0.000` | `0.000` | `0.000` | `0.000` | `0.000` |
| `sparse_only` (Postgres FTS) | `0.200` | `0.500` | `0.700` | `0.3583` | `0.4418` | `0.3583` | `0.700` |
| `baseline_hybrid_rrf` (broken FlashRank) | `0.000` | `0.200` | `0.200` | `0.1000` | `0.1262` | `0.1000` | `0.200` |
| **`tuned_hybrid_flashrank`** | **`0.800`** | **`0.900`** | **`0.900`** | **`0.8500`** | **`0.8631`** | **`0.8500`** | **`0.900`** |

*(Superscript `ranx` paired significance: `tuned_hybrid_flashrank` significantly outperformed `dense_only`, `sparse_only`, and `baseline_hybrid_rrf` at `p < 0.05` on Hit@1, MRR@6, and NDCG@6.)*

#### Stage 2 Post-Backfill Verification (100% Vector Coverage: `5,233 / 5,233` Valid 768d Chunks)
After repairing all `4,230` zero-filled child embeddings (`710` via `GEMINI_API_KEY` + `3,520` via OpenRouter `google/gemini-embedding-2` at `$0.48` total cost) and adding an OpenRouter fallback in `backend/app/embeddings.py` (`evaluations/results/ranx_post_backfill.json`):

| Model Configuration | Hit Rate@1 | Hit Rate@3 | Hit Rate@6 | MRR@6 | NDCG@6 | MAP@6 | Recall@6 |
|---|---|---|---|---|---|---|---|
| `dense_only_post_backfill` (pgvector cosine) | `0.700` | `0.900` | **`1.000`** | `0.8250` | `0.8693` | `0.8250` | **`1.000`** |
| `sparse_only` (Postgres FTS) | `0.200` | `0.500` | `0.700` | `0.3733` | `0.4536` | `0.3733` | `0.700` |
| `baseline_hybrid_rrf` (unreranked post-backfill) | `0.600` | `0.900` | **`1.000`** | `0.7533` | `0.8149` | `0.7533` | **`1.000`** |
| **`tuned_hybrid_flashrank` (Final Production)** | **`0.900`** | **`1.000`** | **`1.000`** | **`0.9500`** | **`0.9631`** | **`0.9500`** | **`1.000`** |

- **`Q6_semantic_women_children` (Article 15(3) Recovery)**: Previously missed (`0.00`) due to zeroed embeddings; post-backfill scored **`Rank #1` (`dense_rank1_hit=True`, `hybrid_rank1_hit=True`)**.

### 4.2 End-to-End Baseline vs. Tuned Custom RAGAS Harness (`backend/scripts/eval_rag.py`, Gemini Judge)

| Metric | Pre-Fix Baseline | Post-Fix Tuned | Net Delta |
|---|---|---|---|
| `raw_hit_at_k` | `0.2000` | `0.9000` | **+0.7000 (+350%)** |
| `verified_hit_at_k` | `0.1000` | `0.9000` | **+0.8000 (+800%)** |
| `verified_mrr` | `0.1000` | `0.8500` | **+0.7500 (+750%)** |
| `ragas_context_precision` | `0.0000` | `0.9000` | **+0.9000** |
| `ragas_context_recall` | `0.0367` | `0.9000` | **+0.8633** |
| `ragas_faithfulness` | `0.1982` | `0.8268` | **+0.6286 (+317%)** |
| `ragas_answer_relevancy` | `0.8730` | `0.8664` | `-0.0066` |
| `oos_abstention_rate` | `1.0000` | `1.0000` | Maintained at **100%** |

### 4.3 Multi-Framework Cross-Evaluation Matrix (Canonical Trace Set, `evaluations/results/`)

| Framework | Version | Evaluation Layer | Primary Aggregate Metrics | Judge / Execution Engine |
|---|---|---|---|---|
| **ranx** | `0.3.21` | Deterministic IR & Significance | `Hit@1=0.80`, `Hit@6=0.90`, `MRR@6=0.85`, `NDCG@6=0.8631` | Deterministic (`qrels` vs Postgres/FlashRank runs) |
| **RAGAS** | `0.4.4` | Reference-Aware RAG Triad (`collections`) | `CtxPrec=0.95`, `CtxRec=0.85`, `Faithfulness=0.6129`, `AnsRel=0.8527` | `groq:openai/gpt-oss-120b` (Q1–Q8) / `gpt-oss-20b` (Q9–Q10) + `gemini-embedding-001` (768d) |
| **DeepEval** | `4.3.7` | Unit-Tested RAG + Custom Legal Rubric | `Faithfulness=0.993`, `AnsRel=0.9231`, `CtxPrec=0.75`, `CtxRec=0.75`, `LegalGEval=0.73` | `groq:qwen/qwen3.8-27b` (Q1–Q8) / `gpt-oss-20b` (Q9–Q10) |
| **TruLens** | `2.17.2` | Trace-Level RAG Triad & Span Feedback | `ContextRelevance=0.9333`, `Groundedness=0.7867`, `AnswerRelevance=1.00` | `google:gemini-2.5-flash` (SQLite session) |
| **Arize Phoenix Evals** | `5.0.0` | LLM-as-Judge Templates | `Faithfulness=0.90`, `NonHallucination=0.80`, `DocRelevance=0.70`, `Correctness=1.00` | `google:gemini-2.5-flash` |
| **Promptfoo** | `0.128.0` | Deterministic Regex + Red-Team CI Gate | `PassRate=1.00 (12/12 passed, 0 failed)` in `22.07s` | Local Python provider + JS/Regex assertions |
| **Langfuse** | `5.3.0` | Production Trace & Dataset Platform | `Status=uploaded (auth_verified=True)`, `Dataset=vidhaan-ai-legal-rag-v0.3.2`, `12` 3-span traces logged | Langfuse Cloud OTel SDK + cross-framework trace scores |

---

## 5. Per-Case Cross-Framework Agreement & Divergence Analysis (n=10 In-Corpus)

| Case ID | Topic / Statute | RAGAS Faith | DeepEval Faith | TruLens Grounded | Phoenix Faith | RAGAS CtxRec | DeepEval GEval | Key Diagnostic Observation |
|---|---|---|---|---|---|---|---|---|
| `Q1_arb_s12` | Arbitration Act s.12 | `0.750` | `1.000` | `0.167` | `1.000` | `0.500` | `0.400` | Parent doc focused more heavily on s.11/s.13 context window; TruLens caught missing Fifth Schedule detail while Phoenix passed on legal correctness (`1.0`). |
| `Q2_contract_s124` | Contract Act s.124 | `0.625` | `1.000` | `0.818` | `1.000` | `1.000` | `1.000` | Strong consensus; RAGAS penalized explanatory commentary beyond exact text. |
| `Q3_const_art14` | Constitution Art. 14 | `0.667` | `1.000` | `1.000` | `1.000` | `1.000` | `1.000` | Verbatim Art. 14 match cleanly retrieved (`TruLens=1.0`, `DeepEval=1.0`). |
| `Q4_semantic_indemnity` | Contract s.124–125 | `0.778` | `1.000` | `1.000` | `1.000` | `1.000` | `1.000` | Semantic phrasing successfully mapped to Indemnity provisions. |
| `Q5_semantic_arb_appoint` | Arbitration Act s.11 | `0.563` | `1.000` | `0.833` | `1.000` | `1.000` | `1.000` | High recall (`1.0`); RAGAS Precision (`0.50`) reflected multi-parent ordering. |
| `Q6_semantic_women_children` | Constitution Art. 15(3) | `0.100` | `1.000` | `0.111` | `0.0/mixed` | `0.000` | `0.400` | **Cross-framework retrieval miss flag**: 80.8% zeroed dense vectors caused FTS miss; Vidhaan Grader correctly triggered `parametric_fallback` instead of fake citation. |
| `Q7_indemnity_vs_guarantee` | Contract s.124 vs s.126 | `0.833` | `1.000` | `0.938` | `1.000` | `1.000` | `0.000` | DeepEval `ContextualPrecision/Recall` & `GEval` zeroed on Q7 when 2.8k excerpt window split Sec 124/126 comparison across chunks; RAGAS/TruLens scored high (`0.833`/`0.938`). |
| `Q8_arb_s34_set_aside` | Arbitration Act s.34 | `0.286` | `0.930` | `1.000` | `1.000` | `1.000` | `1.000` | High divergence: long structured s.34 explanation passed TruLens (`1.0`) & DeepEval (`0.93`) cleanly, while strict statement-by-statement RAGAS penalized formatting elaborations under `max_chars=4500`. |
| `Q9_tpa_s106_lease` | TPA s.106 (15 days notice) | `0.778` | `1.000` | `1.000` | `1.000` | `1.000` | `0.700` | Clean exact lookup; DeepEval GEval deducted strictly for `[Source N]` tag style formatting difference. |
| `Q10_limitation_s5` | Limitation Act s.5 | `0.750` | `1.000` | `1.000` | `1.000` | `1.000` | `0.800` | Accurately cited Order XXI CPC exclusion (`Context Precision=1.0`, `Recall=1.0`). |

---

## 6. Comparative Framework Assessment (Methodological Findings)

| Dimension | Best Framework | Operational Why |
|---|---|---|
| **Retrieval Diagnosis & Ablation** | **`ranx` (`0.3.21`)** | Deterministic, sub-second, zero LLM cost, statistical `p < 0.05` significance testing across Dense, Sparse, RRF, and Cross-Encoder stages. |
| **CI/CD & Adversarial Security** | **`Promptfoo` (`0.128.0`)** | Ran 12 tests (citation regex, forbidden terms, OOS refusal, prompt-injection defense) in `22.07s` with zero LLM-judge variance. |
| **Sentence-Level Attribution** | **`TruLens` (`2.17.2`)** | Claim-by-supporting-evidence decomposition caught partial context holes (`Q1`, `Q6`) missed by coarse binary judges. |
| **Domain Rubrics & Unit Tests** | **`DeepEval` (`4.3.7`)** | Custom `GEval` ("LegalCitationAccuracy") penalized even subtle citation style/format mismatches cleanly (`0.73`), though multi-metric runs consume high TPM/RPD quota. |
| **Strict NLI Decomposition** | **`RAGAS` (`0.4.4`)** | Flagged unsupported prose elaborations ruthlessly (`Faithfulness=0.6129` on condensed windows vs `0.8268` on full verified contexts), while `GoogleEmbeddings` required wrapping `gemini-embedding-001` at fixed `768d` to avoid `(3,1024)`/`(3072,1)` shape mismatches. |
| **Rapid Qualitative Audit** | **`Arize Phoenix` (`5.0.0`)** | Fast template evaluators (`Faithfulness`, `Hallucination`, `DocumentRelevance`, `Correctness`) with concise human-readable explanations. |
| **Production Telemetry** | **`Langfuse` (`5.3.0`)** | Verified live dataset (`vidhaan-ai-legal-rag-v0.3.2`) + 12 hierarchical 3-span traces (`retriever` → `guardrail` → `generation`) with cross-framework scores attached on `https://cloud.langfuse.com`. |

### Key Practical Engineering Bottleneck Observed During Multi-Framework Benchmarking
Heavy NLI evaluators (`RAGAS 0.4.4`, `DeepEval 4.3.7`) invoke **10–15 structured LLM calls per query**, exhausting free-tier Gemini (`500 RPD`) and Groq (`8,000 TPM / 200k TPD`) quotas unless requests are carefully windowed (`2.2k–4.5k` focused excerpts around query terms) and paired with deterministic gates (`ranx`, `Promptfoo`) on every PR.

---

## 7. Next Engineering Steps for Academic Publication & Production Hardening

1. **Backfill Zero Child Vectors in Production — COMPLETED**: Executed `backend/scripts/backfill_zero_embeddings.py` against Supabase `child_documents`, updating all `4,230` zero-filled rows (`5,233 / 5,233` valid `768d` vectors, `0` remaining zeros), lifting `dense_only` Hit@6 from `0.000` to `1.000` and recovering `Q6` (`Article 15(3)`) at Rank #1. Also added automatic OpenRouter `google/gemini-embedding-2` fallback in `backend/app/embeddings.py`.
2. **Adopt Hybrid Two-Tier Evaluation**: Run `ranx` + `Promptfoo` on every commit (`< 25s`, `$0` judge cost) and run `TruLens` + `RAGAS` / `DeepEval` on release tags.
3. **Wire Production Runtime Spans to Langfuse (Offline Benchmark Completed)**: The 12-case benchmark dataset and cross-scored 3-span traces are live in Langfuse Cloud (`https://cloud.langfuse.com/project/cmxq4x7y402f8ad0illcmwbhw`); next, forward live `/api/chat` spans from FastAPI to track real-world production latency and abstention rates.

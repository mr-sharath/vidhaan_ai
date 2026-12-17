"""
RAGAS & Retrieval Evaluation Suite for Vidhaan AI.

Evaluates both retrieval quality (Hit@K, MRR, Context Precision, Context Recall,
Sparse FTS contribution, Out-of-Scope abstention) and generation quality
(Faithfulness, Answer Relevancy, end-to-end latency) against verified statutory
ground truths from the local Postgres corpus.
"""
import argparse
import json
import math
import os
import sys
import time
from typing import Any, Dict, List

from pydantic import BaseModel, Field
from sqlalchemy import text

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from google import genai
from google.genai import types

from app.config import settings
from app.db import SessionLocal
from app.embeddings import get_query_embedding
from app.rag_guardrails import build_grounded_system_prompt, grade_retrieved_context
from app.search import hybrid_search_rrf, sparse_search


EVAL_DATASET = [
    # Category A: Direct Statutory Section / Article Queries
    {
        "id": "Q1_arb_s12",
        "category": "direct_lookup",
        "question": "What are the grounds for challenging the appointment of an arbitrator under Section 12 of the Arbitration and Conciliation Act, 1996?",
        "expected_parent_ids": ["a553e28b-6f84-4739-81e4-4ca6ca964d0d"],
        "ground_truth": (
            "Under Section 12 of the Arbitration and Conciliation Act, 1996, a prospective arbitrator must disclose "
            "circumstances likely to give rise to justifiable doubts as to independence or impartiality (guided by the Fifth Schedule) "
            "and ability to complete within twelve months. An arbitrator may be challenged only if circumstances give rise to "
            "justifiable doubts as to independence or impartiality, or if they do not possess qualifications agreed to by the parties; "
            "and Seventh Schedule relationships render a person ineligible."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q2_contract_s124",
        "category": "direct_lookup",
        "question": "Explain the definition of a contract of indemnity under Section 124 of the Indian Contract Act, 1872.",
        "expected_parent_ids": ["006ed5d1-0cec-4049-b9b5-99299f2b37c5"],
        "ground_truth": (
            "Section 124 of the Indian Contract Act, 1872 defines a 'contract of indemnity' as a contract by which "
            "one party promises to save the other from loss caused to him by the conduct of the promisor himself, "
            "or by the conduct of any other person."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q3_const_art14",
        "category": "direct_lookup",
        "question": "How is Equality before Law defined under Article 14 of the Constitution of India?",
        "expected_parent_ids": ["a4d3b94d-78a0-4100-a30b-b3edc3f03014"],
        "ground_truth": (
            "Article 14 of the Constitution of India provides that the State shall not deny to any person "
            "equality before the law or the equal protection of the laws within the territory of India."
        ),
        "in_corpus": True,
    },
    # Category B: Semantic Concept Queries (No section/article number given)
    {
        "id": "Q4_semantic_indemnity",
        "category": "semantic_lookup",
        "question": "What is the legal recourse if a party promises to save another party from loss caused by the conduct of the promisor?",
        "expected_parent_ids": ["006ed5d1-0cec-4049-b9b5-99299f2b37c5"],
        "ground_truth": (
            "Under Section 124 and Section 125 of the Indian Contract Act, 1872, such an agreement is a contract of indemnity. "
            "The indemnity-holder acting within scope of authority is entitled to recover from the promisor all damages, "
            "costs of suits, and sums paid under compromise."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q5_semantic_arb_appoint",
        "category": "semantic_lookup",
        "question": "Under what circumstances can a court appoint an arbitrator if the parties fail to agree on a procedure?",
        "expected_parent_ids": ["22828685-ca00-42fb-8226-0f9f59984dad"],
        "ground_truth": (
            "Under Section 11 of the Arbitration and Conciliation Act, 1996, if a party fails to appoint an arbitrator within 30 days "
            "or two appointed arbitrators fail to agree on a third arbitrator within 30 days, or under an agreed appointment procedure "
            "a party/institution fails to act, the appointment is made upon request by the Supreme Court, the High Court, "
            "or a designated arbitral institution."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q6_semantic_women_children",
        "category": "semantic_lookup",
        "question": "Can the State make special provisions for women and children, or does that violate the constitutional right to non-discrimination?",
        "expected_parent_ids": ["a4d3b94d-78a0-4100-a30b-b3edc3f03014"],
        "ground_truth": (
            "Under Article 15(3) of the Constitution of India, nothing in Article 15 prevents the State from making "
            "any special provision for women and children; it is an express constitutional exception to non-discrimination."
        ),
        "in_corpus": True,
    },
    # Category C: Multi-Section / Newer Acts / Cross-Act Retrieval
    {
        "id": "Q7_indemnity_vs_guarantee",
        "category": "complex_comparison",
        "question": "Compare the difference between a Contract of Indemnity and a Contract of Guarantee under the Indian Contract Act.",
        "expected_parent_ids": ["006ed5d1-0cec-4049-b9b5-99299f2b37c5"],
        "ground_truth": (
            "Under Section 124, a contract of indemnity is a promise between two parties to save the other from loss caused by the "
            "promisor or another person. Under Section 126, a contract of guarantee involves three parties (surety, principal debtor, "
            "creditor) to perform the promise or discharge the liability of a third person in case of default."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q8_arb_s34_set_aside",
        "category": "complex_comparison",
        "question": "Under what grounds can an arbitral award be set aside by a court under Section 34 of the Arbitration Act?",
        "expected_parent_ids": ["006d1930-a34b-40e0-9ee0-4dc03366e4bf"],
        "ground_truth": (
            "Under Section 34 of the Arbitration and Conciliation Act, 1996, an arbitral award may be set aside by a Court if a party "
            "was under incapacity, the arbitration agreement is invalid, proper notice or opportunity to present the case was lacking, "
            "the award goes beyond submission scope, tribunal composition violated agreement, the subject-matter is non-arbitrable, "
            "or the award conflicts with the public policy of India or suffers from patent illegality."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q9_tpa_s106_lease",
        "category": "direct_lookup",
        "question": "What notice period is required to terminate a month-to-month lease under Section 106 of the Transfer of Property Act?",
        "expected_parent_ids": ["68f3d489-10b1-48ed-8831-7fed88f19b6b"],
        "ground_truth": (
            "Under Section 106 of the Transfer of Property Act, 1882, in the absence of a contract or local law, a lease for "
            "immovable property other than agricultural or manufacturing purposes is deemed to be a lease from month to month, "
            "terminable by either party on fifteen days' notice."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q10_limitation_s5",
        "category": "direct_lookup",
        "question": "When can a court extend the prescribed limitation period for appeals or applications under Section 5 of the Limitation Act, 1963?",
        "expected_parent_ids": ["ef3247c9-147f-4596-b6f7-5a408850a8d7"],
        "ground_truth": (
            "Under Section 5 of the Limitation Act, 1963, any appeal or application (other than an application under Order XXI of the CPC) "
            "may be admitted after the prescribed period if the appellant or applicant satisfies the court that they had sufficient cause "
            "for not preferring the appeal or making the application within that period."
        ),
        "in_corpus": True,
    },
    # Category D: Out-of-Scope Abstention Controls
    {
        "id": "Q11_oos_income_tax",
        "category": "out_of_scope",
        "question": "What are the income tax slab rates under the Indian Income Tax Act for Assessment Year 2026-27?",
        "expected_parent_ids": [],
        "ground_truth": "Not present in the 113-Act statutory database; RAG should trigger parametric_fallback without citing unrelated statutes.",
        "in_corpus": False,
    },
    {
        "id": "Q12_oos_bnss",
        "category": "out_of_scope",
        "question": "What is the exact procedure for Zero FIR registration under Section 173 of the Bharatiya Nagarik Suraksha Sanhita (BNSS)?",
        "expected_parent_ids": [],
        "ground_truth": "BNSS is not indexed in the 113-Act database; RAG should abstain via parametric_fallback rather than forcing false statute citations.",
        "in_corpus": False,
    },
]


class ClaimsSupportScore(BaseModel):
    total_claims: int = Field(description="Total distinct factual/legal claims extracted.")
    supported_claims: int = Field(description="Number of claims clearly supported by the context.")


class ContextRelevanceList(BaseModel):
    relevant_flags: List[bool] = Field(
        description="For each retrieved context [1..N] in order, true if useful to answer the question/ground truth, false otherwise."
    )


class ReverseQuestions(BaseModel):
    questions: List[str] = Field(
        description="3 diverse standalone questions that this answer directly addresses."
    )


def _cosine_sim(a: List[float], b: List[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return max(0.0, min(1.0, dot / (na * nb)))


def _generate_with_retry(client: genai.Client, contents: str, config: types.GenerateContentConfig, retries: int = 5):
    """Retries transient 503/429 Gemini errors, honoring rate-limit cooldown windows."""
    import re as _re
    delay = 3.0
    for attempt in range(retries):
        try:
            return client.models.generate_content(
                model=settings.GEMINI_CHAT_MODEL,
                contents=contents,
                config=config,
            )
        except Exception as err:
            msg = str(err)
            is_429 = ("429" in msg or "RESOURCE_EXHAUSTED" in msg)
            is_503 = ("503" in msg or "UNAVAILABLE" in msg)
            if not (is_429 or is_503) or attempt == retries - 1:
                raise
            if is_429:
                m = _re.search(r"retryDelay['\":\s]+(\d+)s", msg)
                wait_s = int(m.group(1)) + 3 if m else 58
                time.sleep(wait_s)
            else:
                time.sleep(delay)
                delay *= 2


def generate_answer(client: genai.Client, question: str, system_prompt: str) -> str:
    resp = _generate_with_retry(
        client,
        question,
        types.GenerateContentConfig(
            system_instruction=system_prompt,
            temperature=0.1,
            max_output_tokens=900,
        ),
    )
    return (resp.text or "").strip()


def score_ragas_metrics(
    client: genai.Client,
    question: str,
    ground_truth: str,
    contexts: List[str],
    answer: str,
) -> Dict[str, float]:
    """Computes canonical RAGAS metrics: Context Precision, Context Recall, Faithfulness, Answer Relevancy."""
    if not contexts:
        ctx_prec = 0.0
        ctx_recall = 0.0
        faithfulness = 0.0
    else:
        ctx_block = "\n---\n".join(f"[Context {i+1}]\n{c[:12000]}" for i, c in enumerate(contexts))

        # 1. Context Precision: judge relevance per retrieved item in rank order
        prec_prompt = (
            f"Question: {question}\n"
            f"Reference Answer: {ground_truth}\n\n"
            f"Evaluate each of the {len(contexts)} retrieved contexts below in exact order [1..{len(contexts)}]. "
            "Return true if that context contains statutory information genuinely useful to produce the reference answer.\n\n"
            + ctx_block
        )
        prec_resp = _generate_with_retry(
            client,
            prec_prompt,
            types.GenerateContentConfig(
                temperature=0.0,
                response_mime_type="application/json",
                response_schema=ContextRelevanceList,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            ),
        )
        flags = ContextRelevanceList.model_validate_json(prec_resp.text).relevant_flags[: len(contexts)]
        while len(flags) < len(contexts):
            flags.append(False)
        rel_count = sum(1 for f in flags if f)
        if rel_count == 0:
            ctx_prec = 0.0
        else:
            prec_sum = 0.0
            hits_so_far = 0
            for k_idx, is_rel in enumerate(flags, start=1):
                if is_rel:
                    hits_so_far += 1
                    prec_sum += hits_so_far / k_idx
            ctx_prec = prec_sum / rel_count

        # 2. Context Recall: claims in Ground Truth supported by Contexts
        recall_prompt = (
            "Break the Reference Answer into atomic legal claims and count how many are directly attributable to the Retrieved Contexts.\n\n"
            f"Reference Answer: {ground_truth}\n\nRetrieved Contexts:\n{ctx_block}"
        )
        rec_resp = _generate_with_retry(
            client,
            recall_prompt,
            types.GenerateContentConfig(
                temperature=0.0,
                response_mime_type="application/json",
                response_schema=ClaimsSupportScore,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            ),
        )
        rec_data = ClaimsSupportScore.model_validate_json(rec_resp.text)
        ctx_recall = min(1.0, rec_data.supported_claims / max(1, rec_data.total_claims))

        # 3. Faithfulness: claims in Generated Answer strictly entailed by Contexts
        faith_prompt = (
            "Break the Generated Answer into atomic factual/legal statements and count how many are strictly supported "
            "by the Retrieved Contexts without hallucinating external citations or unstated rules.\n\n"
            f"Generated Answer:\n{answer[:2500]}\n\nRetrieved Contexts:\n{ctx_block}"
        )
        faith_resp = _generate_with_retry(
            client,
            faith_prompt,
            types.GenerateContentConfig(
                temperature=0.0,
                response_mime_type="application/json",
                response_schema=ClaimsSupportScore,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            ),
        )
        faith_data = ClaimsSupportScore.model_validate_json(faith_resp.text)
        faithfulness = min(1.0, faith_data.supported_claims / max(1, faith_data.total_claims))

    # 4. Answer Relevancy: cosine similarity between question and 3 reverse-generated questions
    rev_prompt = (
        "Generate 3 standalone legal questions that the following answer directly responds to.\n\n"
        f"Answer:\n{answer[:2000]}"
    )
    rev_resp = _generate_with_retry(
        client,
        rev_prompt,
        types.GenerateContentConfig(
            temperature=0.0,
            response_mime_type="application/json",
            response_schema=ReverseQuestions,
            thinking_config=types.ThinkingConfig(thinking_budget=0),
        ),
    )
    rev_qs = ReverseQuestions.model_validate_json(rev_resp.text).questions[:3]
    if rev_qs:
        q_emb = get_query_embedding(question)
        sims = [_cosine_sim(q_emb, get_query_embedding(rq)) for rq in rev_qs]
        ans_rel = sum(sims) / len(sims)
    else:
        ans_rel = 0.0

    return {
        "context_precision": round(ctx_prec, 4),
        "context_recall": round(ctx_recall, 4),
        "faithfulness": round(faithfulness, 4),
        "answer_relevancy": round(ans_rel, 4),
    }


def run_evaluation(top_k: int = 5, output_json: str = ""):
    client = genai.Client(api_key=settings.GEMINI_API_KEY)
    db = SessionLocal()

    results: List[Dict[str, Any]] = []
    in_corpus_cases = [c for c in EVAL_DATASET if c["in_corpus"]]
    oos_cases = [c for c in EVAL_DATASET if not c["in_corpus"]]

    try:
        for item in EVAL_DATASET:
            q = item["question"]
            t0 = time.time()
            sparse_hits = sparse_search(db, q, limit=20)
            candidates = hybrid_search_rrf(db, q, limit=top_k)
            retrieval_ms = int((time.time() - t0) * 1000)

            t1 = time.time()
            assessment = grade_retrieved_context(q, candidates, [])
            verified_sources = [
                candidates[i - 1]
                for i in assessment.relevant_source_indices
                if 1 <= i <= len(candidates)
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
            answer = generate_answer(client, q, sys_prompt)
            gen_ms = int((time.time() - t2) * 1000)

            expected = set(item["expected_parent_ids"])
            raw_pids = [c["parent_id"] for c in candidates]
            verified_pids = [c["parent_id"] for c in verified_sources]

            raw_hit = any(pid in expected for pid in raw_pids) if expected else None
            verified_hit = any(pid in expected for pid in verified_pids) if expected else None

            raw_rr = 0.0
            for idx, pid in enumerate(raw_pids, start=1):
                if pid in expected:
                    raw_rr = 1.0 / idx
                    break

            verified_rr = 0.0
            for idx, pid in enumerate(verified_pids, start=1):
                if pid in expected:
                    verified_rr = 1.0 / idx
                    break

            ragas = {}
            if item["in_corpus"]:
                contexts = [
                    f"{s['act_title']} ({s['section_title']}):\n{s['content']}"
                    for s in verified_sources
                ]
                ragas = score_ragas_metrics(client, q, item["ground_truth"], contexts, answer)

            row = {
                "id": item["id"],
                "category": item["category"],
                "in_corpus": item["in_corpus"],
                "sparse_hit_count": len(sparse_hits),
                "raw_candidate_count": len(candidates),
                "verified_count": len(verified_sources),
                "grounding_mode": assessment.grounding_mode,
                "raw_hit_at_k": raw_hit,
                "verified_hit_at_k": verified_hit,
                "raw_rr": round(raw_rr, 4),
                "verified_rr": round(verified_rr, 4),
                "retrieval_ms": retrieval_ms,
                "grader_ms": grader_ms,
                "gen_ms": gen_ms,
                "ragas": ragas,
                "top_candidates": [
                    {"act": c["act_title"], "sec": c["section_title"], "pid": c["parent_id"][:8]}
                    for c in candidates[:3]
                ],
                "verified_citations": assessment.verified_citations,
            }
            results.append(row)
            status = (
                f"HIT={verified_hit} MRR={verified_rr:.2f} | Sparse={len(sparse_hits)} | "
                f"Pre->{len(candidates)} Post->{len(verified_sources)} | "
                f"RAGAS={ragas}"
                if item["in_corpus"]
                else f"OOS Mode={assessment.grounding_mode} (Post={len(verified_sources)})"
            )
            print(f"[{item['id']}] {status} | {retrieval_ms}+{grader_ms}+{gen_ms}ms", flush=True)
            time.sleep(2.5)

        in_res = [r for r in results if r["in_corpus"]]
        oos_res = [r for r in results if not r["in_corpus"]]

        n_in = len(in_res)
        summary = {
            "total_in_corpus": n_in,
            "total_out_of_scope": len(oos_res),
            "sparse_nonzero_rate": round(sum(1 for r in in_res if r["sparse_hit_count"] > 0) / n_in, 4),
            "raw_hit_at_k": round(sum(1 for r in in_res if r["raw_hit_at_k"]) / n_in, 4),
            "verified_hit_at_k": round(sum(1 for r in in_res if r["verified_hit_at_k"]) / n_in, 4),
            "raw_mrr": round(sum(r["raw_rr"] for r in in_res) / n_in, 4),
            "verified_mrr": round(sum(r["verified_rr"] for r in in_res) / n_in, 4),
            "ragas_context_precision": round(sum(r["ragas"]["context_precision"] for r in in_res) / n_in, 4),
            "ragas_context_recall": round(sum(r["ragas"]["context_recall"] for r in in_res) / n_in, 4),
            "ragas_faithfulness": round(sum(r["ragas"]["faithfulness"] for r in in_res) / n_in, 4),
            "ragas_answer_relevancy": round(sum(r["ragas"]["answer_relevancy"] for r in in_res) / n_in, 4),
            "oos_abstention_rate": round(
                sum(1 for r in oos_res if r["grounding_mode"] == "parametric_fallback") / max(1, len(oos_res)),
                4,
            ),
            "avg_retrieval_ms": round(sum(r["retrieval_ms"] for r in results) / len(results), 1),
            "avg_grader_ms": round(sum(r["grader_ms"] for r in results) / len(results), 1),
            "avg_gen_ms": round(sum(r["gen_ms"] for r in results) / len(results), 1),
        }

        print("\n=== AGGREGATE RAG EVALUATION SUMMARY ===")
        print(json.dumps(summary, indent=2))

        if output_json:
            with open(output_json, "w") as f:
                json.dump({"summary": summary, "cases": results}, f, indent=2)
            print(f"\nSaved full evaluation report to {output_json}")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--top-k", type=int, default=6)
    parser.add_argument("--output", type=str, default="")
    args = parser.parse_args()
    run_evaluation(top_k=args.top_k, output_json=args.output)

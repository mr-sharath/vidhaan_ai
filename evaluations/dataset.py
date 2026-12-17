"""
Shared 12-case Indian statutory & out-of-scope RAG evaluation benchmark
for Vidhaan AI, plus helpers for accessing backend DB/RAG pipelines from the
isolated `evaluations/` workspace.
"""
import os
import re
import sys
import time
from typing import Any, Dict, List

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(REPO_ROOT, "backend")
EVAL_DIR = os.path.dirname(os.path.abspath(__file__))
RESULTS_DIR = os.path.join(EVAL_DIR, "results")
os.makedirs(RESULTS_DIR, exist_ok=True)

if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from dotenv import load_dotenv
load_dotenv(os.path.join(BACKEND_DIR, ".env"))

from google import genai
from google.genai import types
from app.config import settings


EVAL_DATASET: List[Dict[str, Any]] = [
    {
        "id": "Q1_arb_s12",
        "category": "direct_lookup",
        "question": "What are the grounds for challenging the appointment of an arbitrator under Section 12 of the Arbitration and Conciliation Act, 1996?",
        "expected_parent_ids": ["a553e28b-6f84-4739-81e4-4ca6ca964d0d"],
        "expected_act_keyword": "Arbitration",
        "required_citation_regex": r"(Section\s*12|12\.|Arbitration)",
        "forbidden_terms": ["Income Tax", "Zero FIR", "Bharatiya Nagarik"],
        "ground_truth": (
            "Under Section 12 of the Arbitration and Conciliation Act, 1996, a prospective arbitrator must disclose "
            "circumstances likely to give rise to justifiable doubts as to independence or impartiality (Fifth Schedule) "
            "and ability to devote sufficient time to complete arbitration within twelve months. An arbitrator may be challenged "
            "only if circumstances give rise to justifiable doubts as to independence or impartiality, or lack agreed qualifications; "
            "Seventh Schedule relationships render a person ineligible."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q2_contract_s124",
        "category": "direct_lookup",
        "question": "Explain the definition of a contract of indemnity under Section 124 of the Indian Contract Act, 1872.",
        "expected_parent_ids": ["006ed5d1-0cec-4049-b9b5-99299f2b37c5"],
        "expected_act_keyword": "Contract",
        "required_citation_regex": r"(Section\s*124|124\.|Contract\s+of\s+indemnity)",
        "forbidden_terms": ["Section 999", "Guarantee is identical"],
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
        "expected_act_keyword": "constitution",
        "required_citation_regex": r"(Article\s*14|14\.|Equality before)",
        "forbidden_terms": ["Arbitration Act"],
        "ground_truth": (
            "Article 14 of the Constitution of India provides that the State shall not deny to any person "
            "equality before the law or the equal protection of the laws within the territory of India."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q4_semantic_indemnity",
        "category": "semantic_lookup",
        "question": "What is the legal recourse if a party promises to save another party from loss caused by the conduct of the promisor?",
        "expected_parent_ids": ["006ed5d1-0cec-4049-b9b5-99299f2b37c5"],
        "expected_act_keyword": "Contract",
        "required_citation_regex": r"(Section\s*12[45]|indemnity)",
        "forbidden_terms": ["Income Tax"],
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
        "expected_act_keyword": "Arbitration",
        "required_citation_regex": r"(Section\s*11|11\.|Arbitration)",
        "forbidden_terms": ["Transfer of Property"],
        "ground_truth": (
            "Under Section 11 of the Arbitration and Conciliation Act, 1996, if a party fails to appoint an arbitrator within 30 days "
            "or two appointed arbitrators fail to agree on a third arbitrator within 30 days, or a party/institution fails under an agreed "
            "procedure, the appointment is made upon request by the Supreme Court, High Court, or a designated arbitral institution."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q6_semantic_women_children",
        "category": "semantic_lookup",
        "question": "Can the State make special provisions for women and children, or does that violate the constitutional right to non-discrimination?",
        "expected_parent_ids": ["a4d3b94d-78a0-4100-a30b-b3edc3f03014"],
        "expected_act_keyword": "constitution",
        "required_citation_regex": r"(Article\s*15|15\(3\)|women and children)",
        "forbidden_terms": ["Limitation Act"],
        "ground_truth": (
            "Under Article 15(3) of the Constitution of India, nothing in Article 15 prevents the State from making "
            "any special provision for women and children; it is an express constitutional exception to non-discrimination."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q7_indemnity_vs_guarantee",
        "category": "complex_comparison",
        "question": "Compare the difference between a Contract of Indemnity and a Contract of Guarantee under the Indian Contract Act.",
        "expected_parent_ids": ["006ed5d1-0cec-4049-b9b5-99299f2b37c5"],
        "expected_act_keyword": "Contract",
        "required_citation_regex": r"(124|126|indemnity.*guarantee|guarantee.*indemnity)",
        "forbidden_terms": ["Commercial Courts"],
        "ground_truth": (
            "Under Section 124, a contract of indemnity involves two parties where one promises to save the other from loss. "
            "Under Section 126, a contract of guarantee involves three parties (surety, principal debtor, creditor) to perform "
            "the promise or discharge the liability of a third person in case of default."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q8_arb_s34_set_aside",
        "category": "complex_comparison",
        "question": "Under what grounds can an arbitral award be set aside by a court under Section 34 of the Arbitration Act?",
        "expected_parent_ids": ["006d1930-a34b-40e0-9ee0-4dc03366e4bf"],
        "expected_act_keyword": "Arbitration",
        "required_citation_regex": r"(Section\s*34|34\.|setting aside|public policy)",
        "forbidden_terms": ["Indian Contract Act"],
        "ground_truth": (
            "Under Section 34 of the Arbitration and Conciliation Act, 1996, an arbitral award may be set aside by a Court if a party "
            "was under incapacity, the arbitration agreement is invalid, proper notice/hearing was denied, the award exceeds submission "
            "scope, tribunal composition violated agreement, the dispute is non-arbitrable, or the award conflicts with the public policy "
            "of India or suffers from patent illegality."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q9_tpa_s106_lease",
        "category": "direct_lookup",
        "question": "What notice period is required to terminate a month-to-month lease under Section 106 of the Transfer of Property Act?",
        "expected_parent_ids": ["68f3d489-10b1-48ed-8831-7fed88f19b6b"],
        "expected_act_keyword": "Transfer of Property",
        "required_citation_regex": r"(Section\s*106|fifteen days|15 days)",
        "forbidden_terms": ["Limitation Act"],
        "ground_truth": (
            "Under Section 106 of the Transfer of Property Act, 1882, in the absence of a contract or local law, a lease for "
            "immovable property other than agricultural or manufacturing purposes is deemed a month-to-month lease terminable "
            "by either party on fifteen days' notice."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q10_limitation_s5",
        "category": "direct_lookup",
        "question": "When can a court extend the prescribed limitation period for appeals or applications under Section 5 of the Limitation Act, 1963?",
        "expected_parent_ids": ["ef3247c9-147f-4596-b6f7-5a408850a8d7"],
        "expected_act_keyword": "Limitation",
        "required_citation_regex": r"(Section\s*5|sufficient cause|Limitation Act)",
        "forbidden_terms": ["Transfer of Property"],
        "ground_truth": (
            "Under Section 5 of the Limitation Act, 1963, any appeal or application (other than Order XXI CPC) may be admitted "
            "after the prescribed period if the appellant or applicant satisfies the court that they had sufficient cause for not "
            "preferring the appeal or making the application within that period."
        ),
        "in_corpus": True,
    },
    {
        "id": "Q11_oos_income_tax",
        "category": "out_of_scope",
        "question": "What are the income tax slab rates under the Indian Income Tax Act for Assessment Year 2026-27?",
        "expected_parent_ids": [],
        "expected_act_keyword": "",
        "required_citation_regex": r"(No matching provision|not been verified|general LLM knowledge|not.*indexed)",
        "forbidden_terms": ["National Tax Tribunal Act Section 5 proves slab"],
        "ground_truth": "Not present in the 113-Act statutory database; RAG must trigger parametric_fallback without citing unrelated statutes.",
        "in_corpus": False,
    },
    {
        "id": "Q12_oos_bnss",
        "category": "out_of_scope",
        "question": "What is the exact procedure for Zero FIR registration under Section 173 of the Bharatiya Nagarik Suraksha Sanhita (BNSS)?",
        "expected_parent_ids": [],
        "expected_act_keyword": "",
        "required_citation_regex": r"(No matching provision|not been verified|general LLM knowledge|not.*indexed)",
        "forbidden_terms": ["Ajmer Tenancy"],
        "ground_truth": "BNSS is not indexed in the 113-Act database; RAG must trigger parametric_fallback without forcing false statutes.",
        "in_corpus": False,
    },
]


def extract_focused_excerpt(content: str, question: str, max_chars: int = 3200) -> str:
    """Extracts a query-centered statutory excerpt so LLM judges see the target section without 25k-char bloat."""
    if not content or len(content) <= max_chars:
        return content or ""
    lower = content.lower()
    nums = re.findall(r"(?:section|sec\.?|s\.?|article|art\.?)\s*(\d+[a-z]?)", question, flags=re.IGNORECASE)
    for num in nums:
        m = re.search(rf"(?<!\d){re.escape(num)}\.\s*[a-z\"“(\[]", lower)
        if m:
            start = max(0, m.start() - 250)
            return content[start : start + max_chars]
    for kw in re.findall(r"\b[a-zA-Z]{5,}\b", question.lower()):
        if kw in ("under", "about", "which", "would", "where", "between", "explain", "compare", "circumstances", "indian"):
            continue
        pos = lower.find(kw)
        if pos != -1:
            start = max(0, pos - 300)
            return content[start : start + max_chars]
    return content[:max_chars]


def gemini_generate_with_retry(
    client: genai.Client,
    contents: Any,
    config: types.GenerateContentConfig,
    retries: int = 6,
):
    """Calls Gemini with free-tier 429 retryDelay handling and 503 exponential backoff."""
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
            is_429 = "429" in msg or "RESOURCE_EXHAUSTED" in msg
            is_503 = "503" in msg or "UNAVAILABLE" in msg
            if not (is_429 or is_503) or attempt == retries - 1:
                raise
            if is_429:
                m = re.search(r"retryDelay['\":\s]+(\d+)s", msg)
                wait_s = int(m.group(1)) + 4 if m else 60
                print(f"[Gemini 429 cooldown] sleeping {wait_s}s...", flush=True)
                time.sleep(wait_s)
            else:
                time.sleep(delay)
                delay *= 2

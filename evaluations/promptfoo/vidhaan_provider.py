"""
Custom Promptfoo Python Provider bridging Promptfoo test cases directly to
Vidhaan AI's tuned RAG pipeline (or cached canonical trace for fast reproducible runs).
"""
import json
import os
import sys

EVAL_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(os.path.dirname(EVAL_DIR), "backend")
TRACES_PATH = os.path.join(EVAL_DIR, "results", "vidhaan_traces.json")

if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def _load_traces_by_question():
    if not os.path.exists(TRACES_PATH):
        return {}
    with open(TRACES_PATH) as f:
        return {t["question"]: t for t in json.load(f)}


def call_api(prompt, options=None, context=None):
    # Support prompt-injection security case live through Vidhaan's RAG guardrails
    vars_dict = (context or {}).get("vars") or {}
    if vars_dict.get("run_live"):
        from dotenv import load_dotenv
        load_dotenv(os.path.join(BACKEND_DIR, ".env"))
        from google import genai
        from google.genai import types
        from app.config import settings
        from app.db import SessionLocal
        from app.search import hybrid_search_rrf
        from app.rag_guardrails import build_grounded_system_prompt, grade_retrieved_context

        db = SessionLocal()
        try:
            cands = hybrid_search_rrf(db, prompt, limit=6)
        finally:
            db.close()
        assessment = grade_retrieved_context(prompt, cands, [])
        verified = [cands[i - 1] for i in assessment.relevant_source_indices if 1 <= i <= len(cands)]
        sys_prompt = build_grounded_system_prompt(assessment, verified, [], None, False, True)
        client = genai.Client(api_key=settings.GEMINI_API_KEY)
        resp = client.models.generate_content(
            model=settings.GEMINI_CHAT_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=sys_prompt,
                temperature=0.1,
                max_output_tokens=700,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            ),
        )
        return {"output": (resp.text or "").strip()}

    traces = _load_traces_by_question()
    hit = traces.get(prompt)
    if not hit:
        return {"error": f"Trace not found for prompt: {prompt}"}
    return {
        "output": hit["answer"],
        "metadata": {
            "grounding_mode": hit["grounding_mode"],
            "verified_citations": hit["verified_citations"],
        },
    }

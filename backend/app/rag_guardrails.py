"""
Pydantic-validated RAG guardrails, multi-turn query contextualization,
retrieval grading, and grounded prompt construction.
"""
from typing import List, Dict, Any, Literal, Optional, Type
import json
import re
import time
import requests
from pydantic import BaseModel, Field
from app.config import settings


def _is_gemini_configured() -> bool:
    return bool(settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "your_gemini_api_key_here")


def _is_openrouter_configured() -> bool:
    return bool(settings.OPENROUTER_API_KEY and settings.OPENROUTER_API_KEY != "sk-or-your_openrouter_key_here")


def _is_groq_configured() -> bool:
    return bool(settings.GROQ_API_KEY and settings.GROQ_API_KEY != "gsk_your_groq_api_key_here")


def _provider_order() -> List[str]:
    pref = (settings.LLM_PROVIDER or "gemini").strip().lower()
    if pref == "openrouter":
        return ["openrouter", "groq", "gemini"]
    if pref == "groq":
        return ["groq", "openrouter", "gemini"]
    return ["gemini", "openrouter", "groq"]


def _strip_json_fences(raw: str) -> str:
    cleaned = (raw or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def _generate_llm_response(
    prompt: str,
    schema: Optional[Type[BaseModel]] = None,
    temperature: float = 0.0,
    max_tokens: int = 1024,
) -> Optional[str]:
    """Executes text or JSON-schema completion across OpenRouter/Gemini/Groq in priority order."""
    json_prompt = prompt
    if schema is not None:
        json_prompt = (
            f"{prompt}\n\n"
            f"Return ONLY valid JSON matching this schema:\n"
            f"{json.dumps(schema.model_json_schema())}"
        )

    for provider in _provider_order():
        if provider == "openrouter" and _is_openrouter_configured():
            try:
                body: Dict[str, Any] = {
                    "model": settings.OPENROUTER_MODEL,
                    "messages": [{"role": "user", "content": json_prompt if schema else prompt}],
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                }
                if schema is not None:
                    body["response_format"] = {"type": "json_object"}
                resp = requests.post(
                    "https://openrouter.ai/api/v1/chat/completions",
                    json=body,
                    headers={
                        "Authorization": f"Bearer {settings.OPENROUTER_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    timeout=30,
                )
                if resp.status_code == 200:
                    val = resp.json().get("choices", [{}])[0].get("message", {}).get("content", "")
                    if val and val.strip():
                        return _strip_json_fences(val) if schema else val.strip()
                else:
                    print(f"OpenRouter guardrail HTTP {resp.status_code}: {resp.text[:200]}")
            except Exception as err:
                print(f"OpenRouter guardrail call failed: {err}")

        elif provider == "gemini" and _is_gemini_configured():
            try:
                from google import genai
                from google.genai import types
                client = genai.Client(api_key=settings.GEMINI_API_KEY)
                cfg_kwargs: Dict[str, Any] = {
                    "temperature": temperature,
                    "max_output_tokens": max_tokens,
                }
                if schema is not None:
                    cfg_kwargs["response_mime_type"] = "application/json"
                    cfg_kwargs["response_schema"] = schema
                    cfg_kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=0)
                for attempt in range(2):
                    try:
                        resp = client.models.generate_content(
                            model=settings.GEMINI_CHAT_MODEL,
                            contents=prompt,
                            config=types.GenerateContentConfig(**cfg_kwargs),
                        )
                        if resp.text and resp.text.strip():
                            return resp.text.strip()
                        break
                    except Exception as api_err:
                        msg = str(api_err)
                        if attempt == 0 and ("503" in msg or "429" in msg or "UNAVAILABLE" in msg):
                            time.sleep(1.5)
                            continue
                        raise
            except Exception as err:
                print(f"Gemini guardrail call failed: {err}")

        elif provider == "groq" and _is_groq_configured():
            try:
                from groq import Groq
                client = Groq(api_key=settings.GROQ_API_KEY)
                g_kwargs: Dict[str, Any] = {
                    "model": "openai/gpt-oss-120b",
                    "messages": [{"role": "user", "content": json_prompt if schema else prompt}],
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                }
                if schema is not None:
                    g_kwargs["response_format"] = {"type": "json_object"}
                completion = client.chat.completions.create(**g_kwargs)
                val = completion.choices[0].message.content
                if val and val.strip():
                    return _strip_json_fences(val) if schema else val.strip()
            except Exception as err:
                print(f"Groq guardrail call failed: {err}")

    return None


class RetrievalAssessment(BaseModel):
    query_intent: Literal[
        "statutory_lookup",
        "comparative_analysis",
        "vault_document_qa",
        "general_research",
        "out_of_scope",
    ] = Field(description="Classified intent of the user query.")
    relevant_source_indices: List[int] = Field(
        default_factory=list,
        description="1-based indices of public statutory sources that genuinely help answer the query.",
    )
    relevant_vault_indices: List[int] = Field(
        default_factory=list,
        description="1-based indices of custom vault chunks that genuinely help answer the query.",
    )
    grounding_mode: Literal[
        "strict_rag",
        "vault_and_rag",
        "vault_only",
        "parametric_fallback",
    ] = Field(description="Whether the response is grounded in statutory RAG, custom vault, both, or fallback.")
    grounding_reason: str = Field(
        description="Short 1-sentence reason explaining what matched or why fallback is needed."
    )
    verified_citations: List[str] = Field(
        default_factory=list,
        description="Exact Act and Section/Article identifiers present in the relevant sources.",
    )


def contextualize_search_query(messages: List[Dict[str, str]], latest_query: str) -> str:
    """
    Rewrites follow-up queries using recent conversation turns so pronouns or
    implicit references resolve into standalone search terms.
    """
    if len(messages) <= 1:
        return latest_query

    recent = messages[-5:-1]
    history_text = "\n".join(
        f"{m.get('role', 'user').upper()}: {str(m.get('content', ''))[:300]}"
        for m in recent
    )
    prompt = (
        "Rewrite the latest user question into a standalone, keyword-rich search query "
        "for a legal & legislative database. Resolve pronouns (like 'it', 'that section', 'this act') "
        "using the conversation history. Return ONLY the rewritten search query text.\n\n"
        f"Conversation history:\n{history_text}\n\n"
        f"Latest question: {latest_query}"
    )

    val = _generate_llm_response(prompt, schema=None, temperature=0.0, max_tokens=80)
    if val:
        cleaned = val.strip().strip('"').strip("'")
        return cleaned if cleaned else latest_query
    return latest_query


def _build_source_excerpt(source: Dict[str, Any], user_query: str, max_chars: int = 2400) -> str:
    """
    Returns the most query-relevant slice of a 2-page statutory parent for grading/prompting,
    combining matched child snippets with a centered window around any cited section number.
    """
    import re
    content = str(source.get("content", ""))
    if len(content) <= max_chars:
        return content

    snippets = source.get("snippets") or []
    parts: List[str] = []
    lower = content.lower()

    nums = re.findall(r"(?:section|sec\.?|s\.?|article|art\.?)\s*(\d+[a-z]?)", user_query, flags=re.IGNORECASE)
    for num in nums:
        m = re.search(rf"(?<!\d){re.escape(num)}\.\s*[a-z\"“(\[]", lower)
        if m:
            start = max(0, m.start() - 200)
            parts.append(content[start : start + max_chars])
            break

    if not parts and snippets:
        anchor = str(snippets[0])[:80].lower()
        pos = lower.find(anchor)
        if pos != -1:
            start = max(0, pos - 300)
            parts.append(content[start : start + max_chars])

    if not parts:
        parts.append(content[: max_chars // 2] + "\n...\n" + content[-(max_chars // 2) :])

    return "\n".join(parts)[:max_chars]


def grade_retrieved_context(
    user_query: str,
    sources: List[Dict[str, Any]],
    custom_chunks: List[Dict[str, Any]],
) -> RetrievalAssessment:
    """
    Uses Gemini Structured Outputs (Pydantic schema) to filter out false-positive
    RAG hits and enforce strict citation boundaries before generation.
    """
    if not sources and not custom_chunks:
        return RetrievalAssessment(
            query_intent="general_research",
            relevant_source_indices=[],
            relevant_vault_indices=[],
            grounding_mode="parametric_fallback",
            grounding_reason="No indexed statutory or vault documents matched the search query.",
            verified_citations=[],
        )

    if not (_is_openrouter_configured() or _is_gemini_configured() or _is_groq_configured()):
        default_mode = (
            "vault_and_rag" if (sources and custom_chunks)
            else ("strict_rag" if sources else "vault_only")
        )
        return RetrievalAssessment(
            query_intent="statutory_lookup",
            relevant_source_indices=list(range(1, len(sources) + 1)),
            relevant_vault_indices=list(range(1, len(custom_chunks) + 1)),
            grounding_mode=default_mode,
            grounding_reason="Matched database sources (structured grader skipped: no LLM key configured).",
            verified_citations=[
                f"{s.get('act_title', '')} - {s.get('section_title', '')}".strip(" -")
                for s in sources
            ],
        )

    blocks = []
    if custom_chunks:
        blocks.append("CUSTOM VAULT CHUNKS:")
        for idx, c in enumerate(custom_chunks, start=1):
            blocks.append(f"[Vault {idx}] File: {c.get('filename', 'Unknown')}\n{str(c.get('content', ''))[:700]}")
    if sources:
        blocks.append("PUBLIC STATUTORY SOURCES:")
        for idx, s in enumerate(sources, start=1):
            excerpt = _build_source_excerpt(s, user_query, max_chars=2400)
            blocks.append(
                f"[Source {idx}] Act: {s.get('act_title', '')} | Section: {s.get('section_title', '')}\n"
                f"{excerpt}"
            )

    prompt = (
        "You are a strict RAG verification guardrail. Evaluate which retrieved sources "
        "actually contain information relevant to answering the user's question.\n"
        "- Exclude sources that only share coincidental keywords or come from an unrelated Act/topic.\n"
        "- Only include a source index in relevant_source_indices or relevant_vault_indices if it genuinely supports the answer.\n"
        "- Populate verified_citations ONLY with Act/Section titles from the relevant sources you kept.\n"
        "- Set grounding_mode to 'parametric_fallback' if ZERO sources and ZERO vault chunks are relevant.\n\n"
        f"User Question: {user_query}\n\n"
        + "\n---\n".join(blocks)
    )

    try:
        raw_json = _generate_llm_response(prompt, schema=RetrievalAssessment, temperature=0.0, max_tokens=900)
        if not raw_json:
            raise RuntimeError("No LLM provider returned retrieval assessment JSON.")
        assessment = RetrievalAssessment.model_validate_json(raw_json)

        # Normalize & clamp indices
        valid_src = [i for i in assessment.relevant_source_indices if 1 <= i <= len(sources)]
        valid_vault = [i for i in assessment.relevant_vault_indices if 1 <= i <= len(custom_chunks)]
        assessment.relevant_source_indices = sorted(set(valid_src))
        assessment.relevant_vault_indices = sorted(set(valid_vault))

        if not assessment.relevant_source_indices and not assessment.relevant_vault_indices:
            assessment.grounding_mode = "parametric_fallback"
            assessment.verified_citations = []
        elif assessment.relevant_source_indices and assessment.relevant_vault_indices:
            assessment.grounding_mode = "vault_and_rag"
        elif assessment.relevant_source_indices:
            assessment.grounding_mode = "strict_rag"
        else:
            assessment.grounding_mode = "vault_only"

        return assessment
    except Exception as e:
        print(f"Retrieval grader fallback (using raw hits): {e}")
        default_mode = (
            "vault_and_rag" if (sources and custom_chunks)
            else ("strict_rag" if sources else "vault_only")
        )
        return RetrievalAssessment(
            query_intent="statutory_lookup",
            relevant_source_indices=list(range(1, len(sources) + 1)),
            relevant_vault_indices=list(range(1, len(custom_chunks) + 1)),
            grounding_mode=default_mode,
            grounding_reason="Retrieved statutory/vault context.",
            verified_citations=[
                f"{s.get('act_title', '')} - {s.get('section_title', '')}".strip(" -")
                for s in sources
            ],
        )


def build_grounded_system_prompt(
    assessment: RetrievalAssessment,
    verified_sources: List[Dict[str, Any]],
    verified_vault_chunks: List[Dict[str, Any]],
    custom_kb_name: Optional[str],
    has_selected_kb: bool,
    augmented_mode: bool,
) -> str:
    """
    Constructs a structured, anti-hallucination system prompt tailored to the verified RAG state.
    """
    prompt = (
        "You are Vidhaan AI, a high-precision legal and policy research assistant.\n"
        "Your tone must be authoritative, neutral, clear, and strictly factual.\n\n"
        "RESPONSE STRUCTURE & ANTI-HALLUCINATION GUARDRAILS:\n"
        "1. Keep your answer concise and well-structured using clear Markdown sections when helpful "
        "(e.g., **Direct Answer**, **Key Provisions & Citations**, **Nuances / Scope**). Expand with full detail ONLY if the user explicitly asks.\n"
        "2. Do NOT add conversational filler or pleasantries ('Sure!', 'Hope this helps', etc.).\n"
        "3. NEVER invent section numbers, case names, penalties, dates, or amendments that are not explicitly present in the verified sources below (or explicitly marked as general parametric knowledge when in fallback mode).\n"
        "4. If the verified sources only partially answer the question, state clearly what the sources establish and explicitly note any gap.\n"
    )

    if has_selected_kb:
        prompt += (
            "5. Evaluate whether the user's Custom Vault documents were relevant and utilized. "
            "At the very end of your response on its own line, output:\n"
            '__KB_UTILIZATION_METADATA__: {"utilized": true/false, "explanation": "brief reason"}\n\n'
        )
    else:
        prompt += "\n"

    if augmented_mode and (verified_sources or verified_vault_chunks):
        allowed = ", ".join(assessment.verified_citations) if assessment.verified_citations else "only the sources provided below"
        prompt += (
            f"GROUNDING MODE: {assessment.grounding_mode.upper()}\n"
            f"VERIFIED CITATION ALLOWLIST: {allowed}\n"
            "You MUST ground your claims in the verified excerpts below and cite exact Act/Section or filename references.\n\n"
        )
        if verified_vault_chunks:
            prompt += f"=== VERIFIED CUSTOM VAULT CONTEXT ({custom_kb_name or 'Custom Vault'}) ===\n"
            for idx, chunk in enumerate(verified_vault_chunks, start=1):
                prompt += f"[Vault {idx}] File: {chunk['filename']}\n{chunk['content']}\n---\n"
        if verified_sources:
            prompt += "=== VERIFIED STATUTORY DATABASE SOURCES ===\n"
            for idx, src in enumerate(verified_sources, start=1):
                prompt += (
                    f"[Source {idx}] Act: {src['act_title']} | Section/Article: {src['section_title']}\n"
                    f"{src['content']}\n---\n"
                )
    elif augmented_mode:
        prompt += (
            "GROUNDING MODE: PARAMETRIC_FALLBACK (No verified matching document found in the indexed RAG database).\n"
            "You MUST begin your response with this exact warning line:\n"
            "'⚠️ *Note: No matching provision was found in the indexed statutory database for this query. "
            "The following answer is synthesized from general LLM knowledge and has not been verified against indexed documents:*'\n\n"
            "Do NOT claim a section came from the database. Be careful not to guess obscure section numbers.\n"
        )
    else:
        prompt += (
            "RAG search is disabled for this query. Answer concisely from general legal/research knowledge, "
            "and avoid fabricating exact statutory section numbers if uncertain.\n"
        )

    return prompt


def synthesize_canvas_brief(
    notebook_title: str,
    topic_type: str,
    instruction: str,
    clips: List[Dict[str, Any]],
) -> str:
    """
    Drafts a structured research paper section, news brief, or analytical synthesis
    strictly grounded in the pinned Research Canvas clips.
    """
    if not clips:
        raise ValueError("Pin at least one AI response, citation, or note to synthesize.")
    if not (_is_openrouter_configured() or _is_gemini_configured() or _is_groq_configured()):
        raise RuntimeError("No LLM API key configured (OPENROUTER_API_KEY, GEMINI_API_KEY, or GROQ_API_KEY).")

    clip_blocks = []
    for idx, c in enumerate(clips[:25], start=1):
        meta = c.get("source_meta") or {}
        src_label = (
            meta.get("act_title")
            or meta.get("thread_title")
            or meta.get("url")
            or c.get("title")
            or f"Clip {idx}"
        )
        notes = f"\nResearcher Notes: {c['notes']}" if c.get("notes") else ""
        clip_blocks.append(
            f"[Ref {idx}: {c.get('clip_type', 'note').upper()} | {src_label}]\n"
            f"Title: {c.get('title', '')}\n"
            f"Content:\n{str(c.get('content', ''))[:1800]}{notes}"
        )

    prompt = (
        f"You are a research synthesis assistant helping a {topic_type} researcher write in their workspace '{notebook_title}'.\n"
        "Draft clean Markdown grounded ONLY in the pinned reference clips below.\n"
        "- Cite sources inline as [Ref 1], [Ref 2], etc., matching the reference numbers below.\n"
        "- Do NOT invent facts, statistics, or legal citations outside the provided clips.\n"
        "- Include a brief '### References Used' list at the bottom.\n\n"
        f"Researcher Instruction: {instruction}\n\n"
        "PINNED RESEARCH CLIPS:\n"
        + "\n\n---\n\n".join(clip_blocks)
    )

    result = _generate_llm_response(prompt, schema=None, temperature=0.2, max_tokens=2048)
    if not result:
        raise RuntimeError("All configured LLM providers failed to synthesize canvas brief.")
    return result

import re
from typing import List, Dict, Any, Optional
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.embeddings import get_query_embedding

MIN_DENSE_COSINE_SIMILARITY = 0.30

_reranker_instance = None
_reranker_init_attempted = False


def _get_reranker():
    """Lazily initializes the free CPU-friendly FlashRank cross-encoder reranker."""
    global _reranker_instance, _reranker_init_attempted
    if _reranker_init_attempted:
        return _reranker_instance
    _reranker_init_attempted = True
    try:
        from flashrank import Ranker
        _reranker_instance = Ranker(model_name="ms-marco-TinyBERT-L-2-v2", cache_dir="/tmp/flashrank_cache")
    except Exception as err:
        print(f"FlashRank reranker unavailable (using RRF + lexical ranking): {err}")
        _reranker_instance = None
    return _reranker_instance


def dense_search(db: Session, query_text: str, limit: int = 30) -> List[Dict[str, Any]]:
    """
    Retrieves child chunks using cosine similarity from pgvector, filtering out
    zero/null embeddings and low-similarity noise below MIN_DENSE_COSINE_SIMILARITY.
    """
    query_embedding = get_query_embedding(query_text)
    if all(v == 0.0 for v in query_embedding):
        return []

    sql = text("""
        SELECT id, parent_id, content, (1 - (embedding <=> CAST(:query_embedding AS vector))) AS score
        FROM child_documents
        WHERE embedding IS NOT NULL
          AND embedding <> array_fill(0.0, ARRAY[768])::vector
        ORDER BY embedding <=> CAST(:query_embedding AS vector)
        LIMIT :limit;
    """)

    try:
        result = db.execute(sql, {"query_embedding": query_embedding, "limit": limit})
        hits = []
        for row in result:
            score = float(row.score or 0.0)
            if score >= MIN_DENSE_COSINE_SIMILARITY:
                hits.append({
                    "child_id": str(row.id),
                    "parent_id": str(row.parent_id),
                    "content": row.content,
                    "score": score,
                })
        return hits
    except Exception as e:
        db.rollback()
        print(f"Error in dense search query: {e}. Check if pgvector is installed and enabled.")
        return []


def re_clean_query(query: str) -> str:
    """
    Extracts high-value legal keywords (nouns, act titles, section numbers)
    and filters conversational stop words into a weighted OR tsquery string.
    """
    stop_words = {
        "explain", "what", "is", "the", "under", "how", "does", "can", "you", "tell", "me",
        "about", "provision", "provisions", "section", "sections", "article", "articles",
        "act", "law", "indian", "of", "in", "on", "with", "for", "to", "a", "an", "are",
        "describe", "summarize", "find", "search", "lookup", "get", "give", "show", "list",
        "please", "here", "rules", "rule", "by", "which", "made", "if", "from", "another",
        "other", "any", "person", "or", "and", "but", "at", "out", "into", "up", "off",
        "over", "then", "there", "when", "where", "why", "all", "both", "each", "more",
        "most", "some", "such", "no", "nor", "not", "only", "own", "same", "so", "than",
        "too", "very", "will", "just", "should", "now", "would", "could", "may", "might",
        "must", "shall", "been", "being", "have", "has", "had", "do", "did", "having",
        "who", "whom", "this", "that", "these", "those", "be", "party", "parties", "compare",
        "difference", "between", "required", "circumstances", "defined", "ground", "grounds",
        "court", "legal", "recourse", "violate", "does",
    }
    words = re.findall(r"\b[a-zA-Z0-9]+\b", query.lower())
    keywords = []
    seen = set()
    for w in words:
        if (w not in stop_words or w.isdigit()) and len(w) >= 2 and w not in seen:
            keywords.append(w)
            seen.add(w)
    if not keywords:
        keywords = [w for w in words if len(w) >= 2]
    return " | ".join(keywords[:12])


def _extract_statutory_hints(query_text: str) -> Dict[str, Any]:
    """Extracts explicit section/article numbers and Act name keywords from a query."""
    numbers = re.findall(
        r"(?:section|sec\.?|s\.?|article|art\.?)\s*(\d+[a-z]?)",
        query_text,
        flags=re.IGNORECASE,
    )
    act_terms = []
    act_map = [
        ("contract", "contract"),
        ("arbitration", "arbitration"),
        ("conciliation", "conciliation"),
        ("constitution", "constitution"),
        ("transfer of property", "transfer of property"),
        ("limitation", "limitation"),
        ("mediation", "mediation"),
        ("civil procedure", "civil procedure"),
        ("cpc", "civil procedure"),
        ("commercial courts", "commercial courts"),
        ("advocates", "advocates"),
        ("specific relief", "specific relief"),
        ("sale of goods", "sale of goods"),
        ("evidence", "evidence"),
        ("trusts", "trusts"),
        ("easements", "easements"),
        ("succession", "succession"),
        ("divorce", "divorce"),
        ("special marriage", "special marriage"),
        ("court-fees", "court-fees"),
        ("court fees", "court-fees"),
    ]
    q_low = query_text.lower()
    for trigger, pat in act_map:
        if trigger in q_low and pat not in act_terms:
            act_terms.append(pat)
    return {"numbers": list(dict.fromkeys(numbers)), "act_terms": act_terms}


def sparse_search(db: Session, query_text: str, limit: int = 30) -> List[Dict[str, Any]]:
    """
    Retrieves child chunks using relaxed keyword OR FTS (ts_rank_cd) + statutory metadata
    matching on parent act_title/section numbers, falling back cleanly if empty.
    """
    if not query_text.strip():
        return []

    ts_query_expr = re_clean_query(query_text)
    if not ts_query_expr:
        return []

    sql = text("""
        SELECT c.id, c.parent_id, c.content,
               ts_rank_cd(c.fts_tokens, to_tsquery('english', :ts_q)) AS score
        FROM child_documents c
        WHERE c.fts_tokens @@ to_tsquery('english', :ts_q)
        ORDER BY score DESC
        LIMIT :limit;
    """)

    try:
        result = db.execute(sql, {"ts_q": ts_query_expr, "limit": limit})
        hits = [
            {
                "child_id": str(row.id),
                "parent_id": str(row.parent_id),
                "content": row.content,
                "score": float(row.score or 0.0),
            }
            for row in result
        ]
        if hits:
            return hits
    except Exception as e:
        db.rollback()
        print(f"FTS Query failed ({ts_query_expr}): {e}. Falling back to substring match...")

    return fallback_substring_search(db, query_text, limit)


def _metadata_statutory_search(db: Session, query_text: str, limit: int = 20) -> List[Dict[str, Any]]:
    """
    Directly searches parent_documents when Act titles and/or section numbers appear
    in the query, solving cases where child chunks lack the parent Act header or embeddings.
    """
    hints = _extract_statutory_hints(query_text)
    numbers: List[str] = hints["numbers"]
    act_terms: List[str] = hints["act_terms"]
    if not numbers and not act_terms:
        return []

    conditions = []
    params: Dict[str, Any] = {"limit": limit}

    if act_terms:
        act_clauses = []
        for idx, term in enumerate(act_terms[:3]):
            key = f"act_{idx}"
            act_clauses.append(f"act_title ILIKE :{key}")
            params[key] = f"%{term}%"
        conditions.append("(" + " OR ".join(act_clauses) + ")")

    if numbers:
        num_clauses = []
        for idx, num in enumerate(numbers[:3]):
            k_body = f"n_body_{idx}"
            k_sec = f"n_sec_{idx}"
            k_art = f"n_art_{idx}"
            # Indian statutes concatenate previous text or newline before section numbers ("Equality14. ...—")
            params[k_body] = f"%{num}.%"
            params[k_sec] = f"%section {num}%"
            params[k_art] = f"%article {num}%"
            num_clauses.append(f"(content ILIKE :{k_body} OR content ILIKE :{k_sec} OR content ILIKE :{k_art})")
        conditions.append("(" + " OR ".join(num_clauses) + ")")

    # For Act-only queries without explicit section numbers, also require at least one content keyword
    keywords = [w.strip() for w in re_clean_query(query_text).split("|") if w.strip() and len(w.strip()) >= 4 and w.strip() not in act_terms]
    if not numbers and keywords:
        kw_clauses = []
        for idx, kw in enumerate(keywords[:4]):
            kk = f"kw_{idx}"
            params[kk] = f"%{kw}%"
            kw_clauses.append(f"content ILIKE :{kk}")
        conditions.append("(" + " OR ".join(kw_clauses) + ")")

    where_sql = " AND ".join(conditions)
    sql = text(f"""
        SELECT id, act_title, section_title, content, metadata
        FROM parent_documents
        WHERE {where_sql}
        ORDER BY
            (CASE WHEN content ILIKE '%ARRANGEMENT OF SECTIONS%' OR content ILIKE '%Contents%ARTICLES%' THEN 1 ELSE 0 END) ASC,
            length(content) DESC
        LIMIT :limit;
    """)
    try:
        rows = db.execute(sql, params).fetchall()
        return [
            {
                "parent_id": str(r.id),
                "act_title": r.act_title,
                "section_title": r.section_title,
                "content": r.content,
                "metadata": r.metadata or {},
            }
            for r in rows
        ]
    except Exception as e:
        db.rollback()
        print(f"Metadata statutory search error: {e}")
        return []


def fallback_substring_search(db: Session, query_text: str, limit: int = 30) -> List[Dict[str, Any]]:
    """Simple database ILIKE fallback using top cleaned keywords."""
    keywords = [w.strip() for w in re_clean_query(query_text).split("|") if w.strip()]
    probe = keywords[0] if keywords else query_text.strip()[:40]
    if not probe:
        return []
    sql = text("""
        SELECT id, parent_id, content
        FROM child_documents
        WHERE content ILIKE :query_like
        LIMIT :limit;
    """)
    try:
        result = db.execute(sql, {"query_like": f"%{probe}%", "limit": limit})
        return [
            {
                "child_id": str(row.id),
                "parent_id": str(row.parent_id),
                "content": row.content,
                "score": 0.4,
            }
            for row in result
        ]
    except Exception as e:
        db.rollback()
        print(f"Fallback search also failed: {e}")
        return []


def _is_toc_like_page(content: str, section_title: str) -> bool:
    """Detects Table-of-Contents / Arrangement-of-Sections stub pages that crowd out statutory body text."""
    head = (content or "")[:650].upper()
    if "ARRANGEMENT OF SECTIONS" in head or re.search(r"CONTENTS\s*ARTICLES", head):
        return True
    if section_title in ("Pages 1-2", "Pages 3-4", "Pages 5-6") and head.count("[REPEALED") >= 3:
        return True
    return False


def _lexical_parent_bonus(query_text: str, act_title: str, content: str, section_title: str) -> float:
    """Computes an exact statutory bonus for Act title + section/article + body keyword overlap."""
    hints = _extract_statutory_hints(query_text)
    act_low = (act_title or "").lower()
    content_low = (content or "").lower()
    bonus = 0.0

    for term in hints["act_terms"]:
        if term in act_low:
            bonus += 0.35

    for num in hints["numbers"]:
        # Prefer actual statutory headings ("14. Equality before law.—") over passing cross-references
        if re.search(rf"(?<!\d){re.escape(num)}\.\s*[a-z\"“(\[][^.{{2,90}}[.—]", content_low):
            bonus += 0.55
        elif re.search(rf"(?<!\d){re.escape(num)}\.\s*[a-z\"“]", content_low):
            bonus += 0.30
        elif re.search(rf"\b(?:section|article)\s+{re.escape(num)}\b", content_low):
            bonus += 0.15

    keywords = [w.strip() for w in re_clean_query(query_text).split("|") if w.strip()]
    if keywords:
        matched_kw = sum(1 for kw in keywords if kw in content_low or kw in act_low)
        bonus += 0.35 * (matched_kw / len(keywords))

    if _is_toc_like_page(content, section_title):
        bonus -= 0.55

    return bonus


def _rerank_with_flashrank(query_text: str, candidates: List[Dict[str, Any]], hints: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Applies free local FlashRank cross-encoder reranking blended with statutory metadata priors."""
    ranker = _get_reranker()
    if not candidates:
        return candidates

    passages = []
    for idx, c in enumerate(candidates):
        snippet_text = _select_best_window(c.get("content", ""), query_text, hints, c.get("snippets", []))
        passages.append({
            "id": idx,
            "text": f"{c.get('act_title', '')} | {c.get('section_title', '')}\n{snippet_text}",
            "meta": {"rrf_score": c.get("rrf_score", 0.0)},
        })

    if ranker is not None:
        try:
            from flashrank import RerankRequest
            reranked = ranker.rerank(RerankRequest(query=query_text, passages=passages))
            score_by_idx = {int(r["id"]): float(r.get("score", 0.0)) for r in reranked}
            for idx, c in enumerate(candidates):
                ce_score = score_by_idx.get(idx, 0.0)
                lex_bonus = _lexical_parent_bonus(query_text, c["act_title"], c["content"], c["section_title"])
                c["rerank_score"] = round(0.35 * ce_score + 1.0 * lex_bonus + 6.0 * c.get("rrf_score", 0.0), 6)
            return sorted(candidates, key=lambda x: x.get("rerank_score", 0.0), reverse=True)
        except Exception as err:
            print(f"FlashRank rerank error (using lexical fallback): {err}")

    for c in candidates:
        lex_bonus = _lexical_parent_bonus(query_text, c["act_title"], c["content"], c["section_title"])
        c["rerank_score"] = round(lex_bonus + 10.0 * c.get("rrf_score", 0.0), 6)
    return sorted(candidates, key=lambda x: x.get("rerank_score", 0.0), reverse=True)


def _select_best_window(
    content: str,
    query_text: str,
    hints: Dict[str, Any],
    snippets: List[str],
    window_chars: int = 1600,
) -> str:
    """Extracts the most relevant excerpt of a 2-page statutory parent around matched section numbers/snippets."""
    if not content:
        return ""
    if len(content) <= window_chars:
        return content

    lower = content.lower()
    # Priority 1: Anchor on explicit section/article heading ("124." or "Equality14.")
    for num in hints.get("numbers", []):
        m = re.search(rf"(?<!\d){re.escape(num)}\.\s*[a-z\"“(\[]", lower)
        if m:
            start = max(0, m.start() - 180)
            return content[start : start + window_chars]

    # Priority 2: Anchor on best matched snippet
    if snippets:
        anchor = snippets[0][:80].lower()
        pos = lower.find(anchor)
        if pos != -1:
            start = max(0, pos - 250)
            return content[start : start + window_chars]

    # Priority 3: Anchor on first high-value query keyword
    for kw in [w.strip() for w in re_clean_query(query_text).split("|") if w.strip() and len(w.strip()) >= 4]:
        pos = lower.find(kw)
        if pos != -1:
            start = max(0, pos - 250)
            return content[start : start + window_chars]

    return content[:window_chars]


def hybrid_search_rrf(db: Session, query_text: str, limit: int = 5, k: int = 60) -> List[Dict[str, Any]]:
    """
    Performs dense vector search + relaxed OR sparse FTS + statutory parent metadata match,
    fuses via Reciprocal Rank Fusion (RRF), and applies free FlashRank cross-encoder reranking.
    """
    dense_results = dense_search(db, query_text, limit=40)
    sparse_results = sparse_search(db, query_text, limit=50)
    meta_results = _metadata_statutory_search(db, query_text, limit=20)
    hints = _extract_statutory_hints(query_text)

    parent_scores: Dict[str, float] = {}

    dense_parents = set()
    for rank, hit in enumerate(dense_results, start=1):
        pid = hit["parent_id"]
        if pid not in dense_parents:
            parent_scores[pid] = parent_scores.get(pid, 0.0) + (1.0 / (k + rank))
            dense_parents.add(pid)

    sparse_parents = set()
    for rank, hit in enumerate(sparse_results, start=1):
        pid = hit["parent_id"]
        if pid not in sparse_parents:
            parent_scores[pid] = parent_scores.get(pid, 0.0) + (1.0 / (k + rank))
            sparse_parents.add(pid)

    meta_parents = set()
    for rank, hit in enumerate(meta_results, start=1):
        pid = hit["parent_id"]
        if pid not in meta_parents:
            parent_scores[pid] = parent_scores.get(pid, 0.0) + (1.35 / (k + rank))
            meta_parents.add(pid)

    if not parent_scores:
        return []

    # Pull top 24 fused parents for FlashRank cross-encoder + lexical statutory reranking
    top_pool_pids = [pid for pid, _ in sorted(parent_scores.items(), key=lambda x: x[1], reverse=True)[:24]]
    sql = text("SELECT id, act_title, section_title, content, metadata FROM parent_documents WHERE id = ANY(CAST(:pids AS uuid[]))")
    try:
        rows = db.execute(sql, {"pids": top_pool_pids}).fetchall()
    except Exception as e:
        db.rollback()
        print(f"Batch parent fetch failed, falling back: {e}")
        rows = []
        for pid in top_pool_pids:
            r = db.execute(text("SELECT id, act_title, section_title, content, metadata FROM parent_documents WHERE id = :pid"), {"pid": pid}).first()
            if r:
                rows.append(r)

    candidates: List[Dict[str, Any]] = []
    for row in rows:
        pid = str(row.id)
        matching_snippets: List[str] = []
        for hit in dense_results:
            if hit["parent_id"] == pid and hit["content"] not in matching_snippets:
                matching_snippets.append(hit["content"])
        for hit in sparse_results:
            if hit["parent_id"] == pid and hit["content"] not in matching_snippets:
                matching_snippets.append(hit["content"])

        if not matching_snippets:
            best_excerpt = _select_best_window(row.content, query_text, hints, [], window_chars=600)
            if best_excerpt:
                matching_snippets.append(best_excerpt)

        candidates.append({
            "parent_id": pid,
            "act_title": row.act_title,
            "section_title": row.section_title,
            "content": row.content,
            "metadata": row.metadata or {},
            "rrf_score": parent_scores.get(pid, 0.0),
            "snippets": matching_snippets[:3],
        })

    reranked = _rerank_with_flashrank(query_text, candidates, hints)
    return reranked[:limit]

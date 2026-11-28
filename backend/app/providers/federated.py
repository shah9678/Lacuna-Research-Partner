"""Federated literature search across the open sources in ``sources.py``.

Runs the selected adapters concurrently, merges duplicates (DOI first, then a
normalised title), ranks, and caps. Per-source stats are returned so the UI can
show which sources answered. If *every* source comes back empty (typically: no
network) it returns arXiv's curated offline sample so the demo always works.
"""
from __future__ import annotations

import asyncio
import math
import re
import time
from datetime import datetime

from . import arxiv, core, crossref, doaj, europepmc, openalex, semantic_scholar
from .base import PaperResult
from .sources import SOURCE_IDS, enabled_source_ids

# Raising fetchers (federation needs to know failure vs. genuinely-empty).
FETCHERS = {
    "openalex": openalex.fetch,
    "semantic_scholar": semantic_scholar.fetch,
    "arxiv": arxiv.fetch,
    "europepmc": europepmc.fetch,
    "crossref": crossref.fetch,
    "doaj": doaj.fetch,
    "core": core.fetch,
}

SOURCE_TIMEOUT = 6.0      # per-source budget: a slow source is reported unavailable rather than stalling the whole search
CACHE_TTL = 600.0         # seconds
MAX_LIMIT = 40

_cache: dict[tuple[str, str, int], tuple[float, list[PaperResult]]] = {}


def clear_cache() -> None:
    _cache.clear()


# ---------------------------------------------------------------------------
# Fetching
# ---------------------------------------------------------------------------
async def _run_source(sid: str, query: str, limit: int) -> tuple[str, list[PaperResult], dict]:
    key = (sid, query.strip().lower(), limit)
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_TTL:
        papers = [dict(p) for p in hit[1]]
        return sid, papers, {"id": sid, "count": len(papers), "ok": True, "ms": 0}
    start = time.perf_counter()
    ok, papers = True, []
    try:
        papers = await asyncio.wait_for(FETCHERS[sid](query, limit), SOURCE_TIMEOUT)
        papers = list(papers or [])
    except Exception:
        ok, papers = False, []
    ms = int((time.perf_counter() - start) * 1000)
    if ok:  # never cache failures, so a blip doesn't stick for 10 minutes
        _cache[key] = (time.monotonic(), [dict(p) for p in papers])
    return sid, papers, {"id": sid, "count": len(papers), "ok": ok, "ms": ms}


def resolve_sources(requested: list[str] | None) -> list[str]:
    enabled = enabled_source_ids()
    if not requested:
        return enabled
    wanted = {s.strip().lower() for s in requested if s}
    chosen = [s for s in SOURCE_IDS if s in wanted and s in enabled]
    return chosen or enabled


# ---------------------------------------------------------------------------
# Merge / de-dup
# ---------------------------------------------------------------------------
def norm_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (title or "").lower())


def _merge_into(dst: PaperResult, src: PaperResult) -> None:
    if len(src.get("abstract") or "") > len(dst.get("abstract") or ""):
        dst["abstract"] = src["abstract"]
    dst["citations"] = max(dst.get("citations") or 0, src.get("citations") or 0)
    for s in src.get("sources") or [src.get("source")]:
        if s and s not in dst["sources"]:
            dst["sources"].append(s)
    # Prefer an open-access PDF; otherwise fill any missing link.
    if src.get("pdf_url") and (not dst.get("pdf_url")
                               or (src.get("open_access") and not dst.get("open_access"))):
        dst["pdf_url"] = src["pdf_url"]
    dst["open_access"] = bool(dst.get("open_access") or src.get("open_access"))
    for field in ("doi", "venue", "authors", "url"):
        if not dst.get(field) and src.get(field):
            dst[field] = src[field]
    if not dst.get("year") and src.get("year"):
        dst["year"] = src["year"]
    topics = list(dst.get("topics") or [])
    seen = {t.lower() for t in topics}
    for t in src.get("topics") or []:
        if t and t.lower() not in seen and len(topics) < 6:
            topics.append(t)
            seen.add(t.lower())
    dst["topics"] = topics
    if dst.get("doi"):
        dst["external_id"] = dst["doi"]


def merge(papers: list[PaperResult]) -> list[PaperResult]:
    """De-duplicate by DOI, then normalised title. Input order = priority order:
    the first record seen for a work keeps its primary ``source``."""
    merged: list[PaperResult] = []
    by_doi: dict[str, int] = {}
    by_title: dict[str, int] = {}
    for p in papers:
        doi = (p.get("doi") or "").lower()
        nt = norm_title(p.get("title", ""))
        idx = by_doi.get(doi) if doi else None
        if idx is None and len(nt) >= 12:
            idx = by_title.get(nt)
        if idx is None:
            rec = dict(p)
            rec["sources"] = list(p.get("sources") or [p.get("source")])
            rec.setdefault("topics", [])
            rec["_rank"] = p.get("_rank", 0)
            merged.append(rec)
            idx = len(merged) - 1
        else:
            _merge_into(merged[idx], p)
            merged[idx]["_rank"] = min(merged[idx]["_rank"], p.get("_rank", 0))
        rec = merged[idx]
        if rec.get("doi"):
            by_doi[rec["doi"].lower()] = idx
        if doi:
            by_doi[doi] = idx
        if len(nt) >= 12:
            by_title.setdefault(nt, idx)
    return merged


# ---------------------------------------------------------------------------
# Ranking
# ---------------------------------------------------------------------------
def score(p: PaperResult, now_year: int | None = None) -> float:
    now_year = now_year or datetime.now().year
    agree = len(p.get("sources") or [])
    s = 2.0 * agree
    s += 1.0 if len(p.get("abstract") or "") > 80 else 0.0
    s += 0.5 * math.log10((p.get("citations") or 0) + 1)
    year = p.get("year") or 0
    if year:
        s += max(0.0, 1.0 - max(0, now_year - year) / 10)   # recency: 1 → 0 over 10y
    s += 1.0 / (1 + (p.get("_rank") or 0))                   # each source's own relevance order
    if _NOTICE.match(p.get("title") or ""):                  # errata/retraction notices aren't research
        s -= 6.0
    return s


_NOTICE = re.compile(r"^\s*(correction|corrigendum|erratum|retraction|retracted|expression of concern)\b", re.I)


def rank(papers: list[PaperResult]) -> list[PaperResult]:
    now = datetime.now().year
    return sorted(papers, key=lambda p: score(p, now), reverse=True)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
async def federated_search(query: str, limit: int = 12,
                           sources: list[str] | None = None) -> dict:
    limit = max(1, min(int(limit or 12), MAX_LIMIT))
    chosen = resolve_sources(sources)
    per_source = limit
    results = await asyncio.gather(*(_run_source(s, query, per_source) for s in chosen))

    pooled: list[PaperResult] = []
    stats: list[dict] = []
    for sid, papers, stat in results:   # gather preserves registry order
        stats.append(stat)
        for i, p in enumerate(papers):
            p = dict(p)
            p["_rank"] = i
            p.setdefault("source", sid)
            p.setdefault("sources", [sid])
            pooled.append(p)

    offline = False
    if not pooled:
        offline = True
        final = arxiv.offline_sample(query, limit)
    else:
        final = rank(merge(pooled))[:limit]

    out = []
    for p in final:
        p = dict(p)
        p.pop("_rank", None)
        p.setdefault("sources", [p.get("source", "arxiv")])
        out.append(p)
    return {"papers": out, "source_stats": stats, "offline": offline}

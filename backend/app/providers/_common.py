"""Shared helpers for the open scholarly-source adapters.

Every adapter module exposes two coroutines:
  - ``fetch(query, limit)``         raises on any failure (used by federation to
                                     report per-source ``ok`` status)
  - ``search_papers(query, limit)`` never raises; returns [] on failure
"""
from __future__ import annotations

import html
import re
from typing import Awaitable, Callable

import httpx

from .base import PaperResult

USER_AGENT = "Lacuna/0.2 (research-partner demo)"
TIMEOUT = 6.0
MAX_AUTHORS = 6


def client(headers: dict | None = None) -> httpx.AsyncClient:
    h = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    if headers:
        h.update(headers)
    return httpx.AsyncClient(timeout=TIMEOUT, headers=h, follow_redirects=True)


def format_authors(names: list[str]) -> str:
    names = [" ".join(str(n).split()) for n in names if n and str(n).strip()]
    if len(names) > MAX_AUTHORS:
        return ", ".join(names[:MAX_AUTHORS]) + " et al."
    return ", ".join(names)


_TAG_RE = re.compile(r"<[^>]+>")


def strip_tags(text: str | None) -> str:
    """Remove JATS/HTML tags and collapse whitespace."""
    if not text:
        return ""
    text = _TAG_RE.sub(" ", str(text))
    text = html.unescape(text)
    text = " ".join(text.split())
    # Crossref/JATS abstracts often start with a literal "Abstract" heading.
    return re.sub(r"^(abstract)[\s:.\-]+", "", text, flags=re.I)


def clean_doi(doi: str | None) -> str:
    if not doi:
        return ""
    d = str(doi).strip().lower()
    for prefix in ("https://doi.org/", "http://doi.org/", "https://dx.doi.org/",
                   "http://dx.doi.org/", "doi:"):
        if d.startswith(prefix):
            d = d[len(prefix):]
    return d.strip()


def to_int(value, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def make_paper(*, source: str, native_id: str, title: str, authors: str = "",
               year: int = 0, url: str = "", abstract: str = "",
               topics: list[str] | None = None, doi: str = "", venue: str = "",
               citations: int | None = None, pdf_url: str = "",
               open_access: bool = False) -> PaperResult:
    doi = clean_doi(doi)
    p = PaperResult(
        external_id=doi or f"{source}:{native_id}",
        title=" ".join((title or "").split()),
        authors=authors or "",
        year=to_int(year),
        source=source,
        url=url or (f"https://doi.org/{doi}" if doi else ""),
        abstract=abstract or "",
        topics=[t for t in (topics or []) if t][:6],
        doi=doi,
        venue=" ".join((venue or "").split()),
        citations=to_int(citations) if citations is not None else 0,
        pdf_url=pdf_url or "",
        open_access=bool(open_access),
        sources=[source],
    )
    return p


def safe(fetch: Callable[[str, int], Awaitable[list[PaperResult]]]):
    """Wrap a raising ``fetch`` into a never-raising ``search_papers``."""
    async def search_papers(query: str, limit: int = 10) -> list[PaperResult]:
        try:
            return await fetch(query, limit)
        except Exception:
            return []
    search_papers.__doc__ = f"Never-raising wrapper around {fetch.__module__}.fetch"
    return search_papers

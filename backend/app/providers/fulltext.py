"""Full-text retrieval and section extraction.

Abstracts are marketing. Authors write abstracts to get the paper accepted, and
nobody advertises what their method cannot do. The gaps this product exists to
find are stated plainly — but they are stated in the Limitations paragraph, the
last three sentences of the Discussion, and the Future Work section, all of
which are invisible to a system that only reads abstracts.

So the corpus is built from full text where it can be had, legally and free:

  * arXiv's own HTML rendering, for preprints from late 2023 onward.
  * PubMed Central's Open Access subset via the BioC API.

Both are open-access endpoints intended for programmatic use. Nothing here
scrapes a paywall or defeats an access control: if a paper is not openly
available we keep the abstract and record that the full text is missing, which
is also what the UI shows.
"""
from __future__ import annotations

import logging
import re
from html.parser import HTMLParser

import httpx

from ..config import get_settings

log = logging.getLogger(__name__)
settings = get_settings()

_ARXIV_HTML = "https://arxiv.org/html/{arxiv_id}"
_PMC_BIOC = (
    "https://www.ncbi.nlm.nih.gov/research/bionlp/RESTful/pmcoa.cgi/BioC_json/{pmcid}/unicode"
)

# Where authors admit things. Ordered by how directly each usually states a gap.
SECTION_PATTERNS: dict[str, re.Pattern] = {
    "limitations": re.compile(
        r"\b(limitation|threats?\s+to\s+validity|shortcoming|caveat|weakness)", re.I),
    "future_work": re.compile(
        r"\b(future\s+(work|direction|research)|open\s+(problem|question)|"
        r"remains?\s+to\s+be|next\s+steps)", re.I),
    "discussion": re.compile(r"\bdiscussion\b", re.I),
    "conclusion": re.compile(r"\b(conclusion|concluding|summary)\b", re.I),
    "methods": re.compile(r"\b(method|materials|experimental\s+setup|approach)\b", re.I),
    "results": re.compile(r"\b(results?|findings|evaluation)\b", re.I),
}

_SKIP_TAGS = {"script", "style", "nav", "footer", "header", "noscript", "math"}
_HEADING_TAGS = {"h1", "h2", "h3", "h4", "h5", "h6"}


class _SectionHTMLParser(HTMLParser):
    """Split a document into (heading, body) blocks. Stdlib only, no new deps."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks: list[tuple[str, list[str]]] = [("", [])]
        self._skip_depth = 0
        self._in_heading = False

    def handle_starttag(self, tag, attrs):
        if tag in _SKIP_TAGS:
            self._skip_depth += 1
        elif tag in _HEADING_TAGS and not self._skip_depth:
            self._in_heading = True
            self.blocks.append(("", []))

    def handle_endtag(self, tag):
        if tag in _SKIP_TAGS and self._skip_depth:
            self._skip_depth -= 1
        elif tag in _HEADING_TAGS:
            self._in_heading = False

    def handle_data(self, data):
        if self._skip_depth or not data.strip():
            return
        heading, body = self.blocks[-1]
        if self._in_heading:
            self.blocks[-1] = ((heading + " " + data).strip(), body)
        else:
            body.append(data.strip())


def _sections_from_html(html: str) -> dict[str, str]:
    parser = _SectionHTMLParser()
    try:
        parser.feed(html)
    except Exception:
        return {}
    sections: dict[str, list[str]] = {}
    for heading, body in parser.blocks:
        text = " ".join(body)
        if not text:
            continue
        for name, pattern in SECTION_PATTERNS.items():
            if pattern.search(heading):
                sections.setdefault(name, []).append(text)
                break
    return {k: _tidy(" ".join(v)) for k, v in sections.items()}


def _sections_from_bioc(payload: list | dict) -> tuple[str, dict[str, str]]:
    """PubMed Central's BioC JSON labels every passage with its section type."""
    documents = payload[0].get("documents", []) if isinstance(payload, list) else []
    body_parts: list[str] = []
    sections: dict[str, list[str]] = {}
    for document in documents:
        for passage in document.get("passages", []):
            text = (passage.get("text") or "").strip()
            if not text:
                continue
            body_parts.append(text)
            heading = (passage.get("infons") or {}).get("section_type", "") or ""
            title = (passage.get("infons") or {}).get("title", "") or ""
            label = f"{heading} {title}"
            for name, pattern in SECTION_PATTERNS.items():
                if pattern.search(label):
                    sections.setdefault(name, []).append(text)
                    break
    return _tidy(" ".join(body_parts)), {k: _tidy(" ".join(v)) for k, v in sections.items()}


def _tidy(text: str) -> str:
    text = re.sub(r"\s+", " ", text)
    return text.strip()[: settings.fulltext_max_chars]


def _arxiv_id(paper: dict) -> str:
    external = paper.get("external_id") or ""
    if paper.get("source") == "arxiv" and external:
        return external
    match = re.search(r"arxiv\.org/(?:abs|html|pdf)/([\w.\-/]+)", paper.get("url") or "")
    return match.group(1).removesuffix(".pdf") if match else ""


async def fetch_full_text(paper: dict) -> dict:
    """Best-effort full text for one paper.

    Always returns a dict; `full_text` is empty when nothing open-access was
    found, and `fulltext_source` records why, so nothing downstream has to guess
    whether it is reading a whole paper or an abstract.
    """
    result = {"full_text": "", "sections": {}, "fulltext_source": "none"}
    if not settings.fulltext_enabled:
        result["fulltext_source"] = "disabled"
        return result

    headers = {"User-Agent": settings.user_agent}
    async with httpx.AsyncClient(
        timeout=25, headers=headers, follow_redirects=True
    ) as client:
        pmcid = paper.get("pmcid") or ""
        if pmcid:
            try:
                resp = await client.get(_PMC_BIOC.format(pmcid=pmcid.replace("PMC", "")))
                if resp.status_code == 200:
                    body, sections = _sections_from_bioc(resp.json())
                    if body:
                        return {"full_text": body, "sections": sections,
                                "fulltext_source": "pmc_oa"}
            except Exception as exc:
                log.debug("PMC full text failed for %s: %s", pmcid, exc)

        arxiv_id = _arxiv_id(paper)
        if arxiv_id:
            try:
                resp = await client.get(_ARXIV_HTML.format(arxiv_id=arxiv_id))
                # arXiv serves HTML only for recent submissions; older ones 404.
                if resp.status_code == 200 and "<html" in resp.text[:2000].lower():
                    sections = _sections_from_html(resp.text)
                    body = _tidy(re.sub(r"<[^>]+>", " ", resp.text))
                    if len(body) > 2000:
                        return {"full_text": body, "sections": sections,
                                "fulltext_source": "arxiv_html"}
            except Exception as exc:
                log.debug("arXiv HTML failed for %s: %s", arxiv_id, exc)

    return result

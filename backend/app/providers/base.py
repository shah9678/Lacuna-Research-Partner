"""Provider interfaces. Swap implementations without touching the API layer.

  DiscoveryProvider — find papers (arXiv, OpenAlex, PubMed).
  ReasoningProvider — narrate what the computed gap map found.

Note what is no longer here: there is no `run_simulation`. Fabricating a
plausible dataset and presenting it as evidence was the most dangerous thing
this codebase did, and the capability is gone rather than merely discouraged.
Design feasibility is answered in `app.science.power` with real statistics.
"""
from __future__ import annotations

from typing import Protocol, TypedDict


class PaperResult(TypedDict, total=False):
    external_id: str
    doi: str
    title: str
    authors: str
    year: int
    source: str
    url: str
    abstract: str
    topics: list[str]
    # Quality and provenance signals — the gap map needs these to tell a quiet
    # region apart from a merely new one, and the user needs them to trust it.
    venue: str
    citation_count: int
    is_retracted: bool
    is_open_access: bool
    pmcid: str
    also_in: list[str]
    # Populated at ingest when open-access full text is available.
    full_text: str
    sections: dict
    fulltext_source: str


class DiscoveryProvider(Protocol):
    name: str

    async def search_papers(self, query: str, limit: int = 10) -> list[PaperResult]: ...


class ReasoningProvider(Protocol):
    """Interprets computed results. It is never the source of a finding.

    Every method receives geometry that `app.science` already established and
    is asked to explain it against the papers that produced it. That constraint
    is the whole design: the model's job is exposition, not discovery, so a
    hallucination shows up as a bad sentence rather than a fake result.
    """

    async def narrate_gaps(self, question: str, gap_map: dict, papers: list[dict]) -> dict: ...
    async def generate_hypotheses(self, question: str, gap: dict, papers: list[dict]) -> dict: ...
    async def design_experiment(self, hypothesis: str, context: dict) -> dict: ...
    async def explain_findings(self, artifacts: list[dict]) -> dict: ...
    async def draft_output(self, fmt: str, question: str, papers: list[dict],
                           artifacts: dict) -> dict: ...


class ProviderUnavailable(RuntimeError):
    """Raised when a required provider is not configured or the call failed.

    Deliberately loud. The previous build caught every exception and silently
    substituted canned text, so a user whose API call failed was charged full
    price for a template and never told. Failing visibly is the correct
    behaviour when someone is paying per action.
    """

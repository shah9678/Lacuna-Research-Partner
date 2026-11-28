"""Provider interfaces. Swap implementations without touching the API layer.

Three capabilities the research partner needs from the outside world:
  - DiscoveryProvider: find papers / sources (arXiv, Semantic Scholar, web).
  - ReasoningProvider: the actual thinking — gaps, hypotheses, experiments.
  - SearchProvider: general web search / scraping (Google et al.).
"""
from __future__ import annotations

from typing import Protocol, TypedDict


class PaperResult(TypedDict, total=False):
    external_id: str
    title: str
    authors: str
    year: int
    source: str
    url: str
    abstract: str
    topics: list[str]
    # Federated-search extras (all optional)
    doi: str
    venue: str
    citations: int
    pdf_url: str
    open_access: bool
    sources: list[str]  # every source id that returned this work


class WebResult(TypedDict, total=False):
    title: str
    url: str
    snippet: str
    source: str


class DiscoveryProvider(Protocol):
    async def search_papers(self, query: str, limit: int = 10) -> list[PaperResult]: ...


class SearchProvider(Protocol):
    async def search_web(self, query: str, limit: int = 8) -> list[WebResult]: ...


class ReasoningProvider(Protocol):
    async def map_gaps(self, question: str, papers: list[dict]) -> dict: ...
    async def generate_hypotheses(self, question: str, papers: list[dict], gaps: dict) -> dict: ...
    async def design_experiment(self, hypothesis: str, context: dict) -> dict: ...
    async def run_simulation(self, experiment: dict) -> dict: ...
    async def explain_findings(self, artifacts: list[dict]) -> dict: ...

"""Outside-world providers.

General web search was removed rather than ported. The gap map measures density
over the *scholarly* literature; mixing in blog posts and press releases adds
points to the map that no peer reviewer would accept as evidence a region is
occupied, which corrupts the one measurement the product sells. Discovery is
arXiv, OpenAlex and PubMed, and nothing else.
"""
from .arxiv import ArxivProvider
from .base import PaperResult, ProviderUnavailable
from .discovery import FederatedDiscovery
from .fulltext import fetch_full_text
from .llm import get_reasoning_provider, reasoning_available
from .openalex import OpenAlexProvider
from .pubmed import PubMedProvider

__all__ = [
    "ArxivProvider",
    "FederatedDiscovery",
    "OpenAlexProvider",
    "PaperResult",
    "ProviderUnavailable",
    "PubMedProvider",
    "fetch_full_text",
    "get_reasoning_provider",
    "reasoning_available",
]

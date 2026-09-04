"""The computational core.

Everything in this package is deterministic, inspectable mathematics — no LLM,
no hardcoded findings. If a number appears in the product, it was computed here
from the user's actual corpus, and the function that produced it is testable.

  embeddings.py  vectorise a corpus (TF-IDF/LSA offline, Voyage when configured)
  gapmap.py      find genuine low-density voids in the literature manifold
  power.py       statistical power / feasibility analysis for a proposed design
"""
from .embeddings import EmbeddingResult, embed_corpus, get_embedding_provider
from .gapmap import build_gap_map
from .power import analyse_feasibility

__all__ = [
    "EmbeddingResult",
    "analyse_feasibility",
    "build_gap_map",
    "embed_corpus",
    "get_embedding_provider",
]

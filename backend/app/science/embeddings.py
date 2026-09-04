"""Corpus vectorisation — the gap map's input, and therefore its ceiling.

The geometry downstream is only as good as the distances fed into it, so this is
the highest-leverage component in the system. Two providers, one interface:

  TfidfEmbeddingProvider  (default) — TF-IDF over title, abstract, and the parts
      of the full text where authors admit what they did not do, reduced with
      truncated SVD (latent semantic analysis). Deterministic, offline, free.

      Its failure mode is specific and matters: it is **lexical**. Two papers
      describing one idea in different vocabulary — "sample size" and "cohort
      magnitude", "distribution shift" and "covariate drift" — land far apart,
      and the empty space between them becomes a void that is purely
      linguistic. On a corpus spanning communities with different jargon, that
      is not a rare edge case; it is the common one.

  VoyageEmbeddingProvider (optional) — dense semantic embeddings. Places those
      two papers together, because it encodes meaning rather than word overlap.
      Costs money per token, so its usage is metered and passed through.

Whichever runs, the result records which one it was and whether it was a
downgrade, and the gap map surfaces that to the user. A map built on lexical
distances should be read differently from one built on semantic distances, and
hiding the difference would be the same class of dishonesty this rewrite exists
to remove.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
from dataclasses import dataclass, field

import numpy as np

from ..config import embedding_pricing, get_settings

log = logging.getLogger(__name__)
settings = get_settings()

# Boilerplate that appears in nearly every abstract and carries no signal about
# what a paper is actually about. Left in, it dominates the TF-IDF space.
_ACADEMIC_STOPWORDS = frozenset(["paper", "study", "propose", "proposed", "present", "presents", "introduce", "introduces", "method", "methods", "approach", "approaches", "result", "results", "show", "shows", "shown", "demonstrate", "demonstrates", "experiment", "experiments", "experimental", "work", "works", "novel", "new", "state", "art", "recent", "recently", "using", "used", "use", "uses", "based", "framework", "model", "models", "technique", "techniques", "significant", "significantly", "improve", "improved", "improvement", "performance", "we", "our", "this", "these", "those", "which", "such", "also", "however", "moreover", "furthermore"])

# Voyage truncates at the model's context limit, but sending 60k characters of
# full text per paper is mostly paying to embed a methods section. The parts
# that carry topical signal are the front matter and the admissions.
_MAX_DOC_CHARS = 12_000

# Conservative characters-per-token, used only to keep a request under Voyage's
# per-call token ceiling. Under-estimating splits into more batches, which is
# harmless; over-estimating would get a request rejected.
_CHARS_PER_TOKEN = 3.2
_MAX_TOKENS_PER_REQUEST = 100_000


@dataclass
class EmbeddingResult:
    """Vectors plus everything the caller needs to bill and to be honest."""

    vectors: np.ndarray
    provider: str
    #: TF-IDF matrix and vocabulary, always populated. Dense vectors have no
    #: words attached to them, so void labelling needs a lexical view regardless
    #: of which provider produced the geometry.
    tfidf: object = None
    vocabulary: object = None
    tokens: int = 0
    usd: float = 0.0
    degraded: bool = False
    degraded_reason: str = ""
    notes: list[str] = field(default_factory=list)


def paper_document(paper: dict) -> str:
    """The text we vectorise for one paper.

    Title is repeated because it is the densest statement of topic; the
    limitations and future-work sections are weighted alongside the abstract,
    because that is where the gaps this product looks for are written down.
    """
    title = (paper.get("title") or "").strip()
    abstract = (paper.get("abstract") or "").strip()
    sections = paper.get("sections") or {}
    admissions = " ".join(
        str(sections.get(key) or "")
        for key in ("limitations", "future_work", "discussion", "conclusion")
    ).strip()

    parts = [title, title, abstract]
    if admissions:
        parts.extend([admissions[:4000], admissions[:4000]])
    return "\n".join(p for p in parts if p)[:_MAX_DOC_CHARS]


def _unit_rows(matrix: np.ndarray) -> np.ndarray:
    """L2-normalise, so cosine distance is a plain dot product downstream."""
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return matrix / norms


# ---------------------------------------------------------------------------
# Lexical (default)
# ---------------------------------------------------------------------------
class TfidfEmbeddingProvider:
    name = "tfidf-lsa"
    is_dense = False

    def embed(self, documents: list[str]) -> tuple[np.ndarray, object, object]:
        from sklearn.decomposition import TruncatedSVD
        from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer

        n = len(documents)
        vectoriser = TfidfVectorizer(
            stop_words=list(ENGLISH_STOP_WORDS | _ACADEMIC_STOPWORDS),
            ngram_range=(1, 2),
            sublinear_tf=True,
            min_df=1,
            # Drop terms present in almost every paper. In a focused corpus those
            # are the topic itself, which says nothing about where a given paper
            # sits *within* it.
            max_df=0.85 if n >= 8 else 1.0,
            max_features=20_000,
            token_pattern=r"(?u)\b[a-zA-Z][a-zA-Z0-9\-]{2,}\b",
        )
        tfidf = vectoriser.fit_transform(documents)
        vocabulary = vectoriser.get_feature_names_out()

        # LSA: fold synonyms together as far as a lexical model can, which is
        # not very far. Cap the rank below the corpus size or SVD is undefined.
        rank = max(2, min(64, tfidf.shape[1] - 1, n - 1))
        if rank < 2 or n < 3:
            return _unit_rows(tfidf.toarray().astype(float)), tfidf, vocabulary

        svd = TruncatedSVD(n_components=rank, random_state=0, algorithm="arpack")
        return _unit_rows(svd.fit_transform(tfidf)), tfidf, vocabulary


# ---------------------------------------------------------------------------
# Dense (optional)
# ---------------------------------------------------------------------------
# Vectors are pure functions of (model, document text), so the same paper never
# needs paying for twice. Re-mapping a corpus after adding five papers then
# costs five embeddings rather than the whole corpus, which is the single
# biggest lever on what this feature costs to run.
_cache: dict[str, list[float]] = {}
_CACHE_LIMIT = 20_000


def _cache_key(model: str, document: str) -> str:
    return hashlib.sha256(f"{model}\x00{document}".encode()).hexdigest()


def clear_cache() -> None:
    _cache.clear()


def _batch(documents: list[str], indices: list[int], batch_size: int):
    """Split into requests that respect both the count and token ceilings."""
    batch: list[int] = []
    budget = 0
    for i in indices:
        cost = len(documents[i]) / _CHARS_PER_TOKEN
        too_many = len(batch) >= batch_size
        too_big = batch and budget + cost > _MAX_TOKENS_PER_REQUEST
        if too_many or too_big:
            yield batch
            batch, budget = [], 0
        batch.append(i)
        budget += cost
    if batch:
        yield batch


class VoyageEmbeddingProvider:
    name = "voyage"
    is_dense = True

    def __init__(self):
        import voyageai  # imported lazily — the default path must not need it

        if not settings.voyage_api_key:
            raise RuntimeError("VOYAGE_API_KEY is not set.")
        self._client = voyageai.AsyncClient(api_key=settings.voyage_api_key)
        self._model = settings.voyage_model
        self._batch_size = getattr(voyageai, "VOYAGE_EMBED_BATCH_SIZE", 128)
        self._lexical = TfidfEmbeddingProvider()

    async def embed(self, documents: list[str]) -> tuple[np.ndarray, object, object, int]:
        # The lexical view runs regardless: dense vectors carry no words, and
        # naming a void needs the vocabulary of the papers around it.
        _, tfidf, vocabulary = self._lexical.embed(documents)

        vectors: list[list[float] | None] = [None] * len(documents)
        pending: list[int] = []
        for i, document in enumerate(documents):
            hit = _cache.get(_cache_key(self._model, document))
            if hit is None:
                pending.append(i)
            else:
                vectors[i] = hit

        tokens = 0
        batches = list(_batch(documents, pending, self._batch_size))
        if batches:
            log.info(
                "Voyage: embedding %d of %d documents in %d request(s); %d served from cache",
                len(pending), len(documents), len(batches), len(documents) - len(pending),
            )
        # Sequential rather than gathered: Voyage rate-limits per account, and a
        # burst of parallel requests on a large corpus trips it. The SDK already
        # retries internally.
        for indices in batches:
            response = await self._client.embed(
                [documents[i] for i in indices],
                model=self._model,
                input_type="document",
                truncation=True,
            )
            tokens += int(getattr(response, "total_tokens", 0) or 0)
            for position, i in enumerate(indices):
                vector = response.embeddings[position]
                vectors[i] = vector
                if len(_cache) < _CACHE_LIMIT:
                    _cache[_cache_key(self._model, documents[i])] = vector

        if any(v is None for v in vectors):
            raise RuntimeError("Voyage returned fewer embeddings than documents.")

        return _unit_rows(np.asarray(vectors, dtype=float)), tfidf, vocabulary, tokens


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
async def embed_corpus(papers: list[dict]) -> EmbeddingResult:
    """Vectorise a corpus with whichever provider is configured.

    Async because the dense path is network I/O. Callers should await this
    *before* handing the vectors to `build_gap_map`, which is pure CPU and
    belongs in a worker thread.
    """
    documents = [paper_document(p) for p in papers]
    lexical = TfidfEmbeddingProvider()

    if settings.embedding_provider != "voyage":
        vectors, tfidf, vocabulary = await asyncio.to_thread(lexical.embed, documents)
        return EmbeddingResult(
            vectors=vectors, provider=lexical.name, tfidf=tfidf, vocabulary=vocabulary,
            notes=[
                "Lexical embeddings: papers that describe the same idea in different "
                "words sit apart, so some empty space on this map is vocabulary rather "
                "than absence. Set EMBEDDING_PROVIDER=voyage for semantic distances."
            ],
        )

    try:
        provider = VoyageEmbeddingProvider()
        vectors, tfidf, vocabulary, tokens = await provider.embed(documents)
    except Exception as exc:
        # Falling back is right — a lexical map beats no map — but doing it
        # silently is not. The degradation is recorded, surfaced in the API
        # response, and shown on the chart.
        log.warning("Voyage embeddings unavailable (%s); falling back to TF-IDF", exc)
        vectors, tfidf, vocabulary = await asyncio.to_thread(lexical.embed, documents)
        return EmbeddingResult(
            vectors=vectors, provider=lexical.name, tfidf=tfidf, vocabulary=vocabulary,
            degraded=True,
            degraded_reason=(
                f"Dense embeddings were requested but unavailable ({exc}). This map was "
                "built from lexical similarity instead, which is weaker at recognising "
                "that two papers say the same thing in different words."
            ),
        )

    price = embedding_pricing(provider._model)
    return EmbeddingResult(
        vectors=vectors, provider=f"{provider.name}:{provider._model}",
        tfidf=tfidf, vocabulary=vocabulary,
        tokens=tokens, usd=tokens * price / 1_000_000,
    )


def get_embedding_provider():
    """The provider that would be used, without embedding anything."""
    if settings.embedding_provider == "voyage" and settings.voyage_api_key:
        try:
            return VoyageEmbeddingProvider()
        except Exception:
            pass
    return TfidfEmbeddingProvider()

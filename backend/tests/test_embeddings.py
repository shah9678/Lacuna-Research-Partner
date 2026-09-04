"""Embedding providers: the gap map's input, and the thing that costs money.

The dense path is exercised against a stub client rather than the live API —
these tests must run offline and must not spend anything — but everything the
stub does not fake (batching, caching, cost arithmetic, degradation reporting)
is the real code path.
"""
from __future__ import annotations

import numpy as np
import pytest

from app.science import embeddings as emb
from app.science.embeddings import (
    EmbeddingResult,
    TfidfEmbeddingProvider,
    _batch,
    embed_corpus,
    paper_document,
)

DOCS = [
    "protein folding kinetics chaperone intermediate denatured state",
    "crystallography diffraction lattice refinement synchrotron phasing",
    "molecular dynamics simulation trajectory solvent ensemble sampling",
    "binding affinity ligand pocket allosteric conformational selection",
    "spectroscopy resonance chemical shift relaxation dipolar coupling",
    "folding intermediate nucleation collapse hydrophobic barrier native",
]


# ---------------------------------------------------------------------------
# Document construction
# ---------------------------------------------------------------------------
def test_document_weights_the_admissions_authors_make():
    """Limitations sections are the whole reason full text is fetched."""
    bare = paper_document({"title": "T", "abstract": "A"})
    with_limits = paper_document({
        "title": "T", "abstract": "A",
        "sections": {"limitations": "we did not test out-of-distribution inputs"},
    })
    assert "out-of-distribution" in with_limits
    assert len(with_limits) > len(bare)
    # Weighted, not merely appended.
    assert with_limits.count("out-of-distribution") == 2


def test_document_is_capped_so_one_paper_cannot_dominate_a_request():
    huge = paper_document({"title": "T", "abstract": "x" * 500_000})
    assert len(huge) <= emb._MAX_DOC_CHARS


# ---------------------------------------------------------------------------
# Lexical provider
# ---------------------------------------------------------------------------
def test_tfidf_returns_unit_vectors_and_a_vocabulary():
    vectors, tfidf, vocabulary = TfidfEmbeddingProvider().embed(DOCS)
    assert vectors.shape[0] == len(DOCS)
    assert np.allclose(np.linalg.norm(vectors, axis=1), 1.0)
    assert len(vocabulary) > 0
    assert tfidf.shape[0] == len(DOCS)


def test_tfidf_is_deterministic():
    a, _, _ = TfidfEmbeddingProvider().embed(DOCS)
    b, _, _ = TfidfEmbeddingProvider().embed(DOCS)
    assert np.allclose(a, b)


def test_tfidf_cannot_see_synonymy():
    """The limitation that justifies the dense provider existing.

    Two documents stating one idea in disjoint vocabulary are near-orthogonal to
    a lexical model, which is exactly how a purely linguistic void opens up.
    """
    same_idea = [
        "we increased the sample size to improve statistical power",
        "the cohort magnitude was enlarged to raise detection sensitivity",
    ]
    vectors, _, _ = TfidfEmbeddingProvider().embed(same_idea + DOCS)
    similarity = float(vectors[0] @ vectors[1])
    assert similarity < 0.5, (
        f"TF-IDF scored these paraphrases {similarity:.2f}; if a lexical model "
        "could see synonymy the dense provider would be pointless"
    )


# ---------------------------------------------------------------------------
# Batching
# ---------------------------------------------------------------------------
def test_batches_respect_the_document_count_ceiling():
    docs = ["short"] * 500
    batches = list(_batch(docs, list(range(500)), batch_size=128))
    assert all(len(b) <= 128 for b in batches)
    assert sum(len(b) for b in batches) == 500


def test_batches_respect_the_token_ceiling():
    """A few very long documents must split even well under the count limit."""
    docs = ["x" * 60_000] * 20
    batches = list(_batch(docs, list(range(20)), batch_size=128))
    assert len(batches) > 1
    for b in batches:
        budget = sum(len(docs[i]) / emb._CHARS_PER_TOKEN for i in b)
        assert budget <= emb._MAX_TOKENS_PER_REQUEST or len(b) == 1


def test_batching_never_drops_or_duplicates_a_document():
    docs = [f"doc {i} " * (i % 40) for i in range(300)]
    batches = list(_batch(docs, list(range(300)), batch_size=128))
    flat = [i for b in batches for i in b]
    assert flat == sorted(flat) == list(range(300))


# ---------------------------------------------------------------------------
# Dense provider, against a stub
# ---------------------------------------------------------------------------
class StubResponse:
    def __init__(self, n, dim=16):
        rng = np.random.default_rng(0)
        self.embeddings = rng.normal(size=(n, dim)).tolist()
        self.total_tokens = n * 100


class StubVoyage:
    """Counts calls so caching and batching are observable."""

    def __init__(self):
        self.calls = 0
        self.documents_seen = 0

    async def embed(self, texts, model=None, input_type=None, truncation=None):
        self.calls += 1
        self.documents_seen += len(texts)
        return StubResponse(len(texts))


@pytest.fixture
def voyage(monkeypatch):
    emb.clear_cache()
    stub = StubVoyage()

    def build(self):
        self._client = stub
        self._model = "voyage-3-large"
        self._batch_size = 128
        self._lexical = TfidfEmbeddingProvider()

    monkeypatch.setattr(emb.VoyageEmbeddingProvider, "__init__", build)
    monkeypatch.setattr(emb.settings, "embedding_provider", "voyage")
    monkeypatch.setattr(emb.settings, "voyage_api_key", "test-key")
    yield stub
    emb.clear_cache()


@pytest.mark.asyncio
async def test_dense_path_returns_unit_vectors_and_reports_cost(voyage):
    papers = [{"title": f"T{i}", "abstract": d} for i, d in enumerate(DOCS)]
    result = await embed_corpus(papers)

    assert result.provider.startswith("voyage:")
    assert result.vectors.shape[0] == len(papers)
    assert np.allclose(np.linalg.norm(result.vectors, axis=1), 1.0)
    assert result.tokens == len(papers) * 100
    assert result.usd > 0, "dense embeddings cost money and must report it"
    assert not result.degraded
    # A lexical view is kept regardless — dense vectors carry no words, and
    # naming a void needs the vocabulary of the papers around it.
    assert result.vocabulary is not None and len(result.vocabulary) > 0


@pytest.mark.asyncio
async def test_cache_means_the_same_paper_is_never_paid_for_twice(voyage):
    papers = [{"title": f"T{i}", "abstract": d} for i, d in enumerate(DOCS)]
    first = await embed_corpus(papers)
    assert voyage.documents_seen == len(papers)

    second = await embed_corpus(papers)
    assert voyage.documents_seen == len(papers), "second run must be fully cached"
    assert second.tokens == 0
    assert second.usd == 0.0
    assert np.allclose(first.vectors, second.vectors)


@pytest.mark.asyncio
async def test_adding_papers_only_embeds_the_new_ones(voyage):
    """The common case: re-map after ingesting a few more papers."""
    papers = [{"title": f"T{i}", "abstract": d} for i, d in enumerate(DOCS)]
    await embed_corpus(papers)
    baseline = voyage.documents_seen

    papers.append({"title": "T-new", "abstract": "entirely different subject matter here"})
    await embed_corpus(papers)
    assert voyage.documents_seen == baseline + 1


@pytest.mark.asyncio
async def test_dense_failure_degrades_loudly_not_silently(monkeypatch):
    """A silent downgrade is the exact pattern this rewrite removed elsewhere."""
    emb.clear_cache()
    monkeypatch.setattr(emb.settings, "embedding_provider", "voyage")
    monkeypatch.setattr(emb.settings, "voyage_api_key", "test-key")

    def explode(self):
        raise RuntimeError("voyage is down")

    monkeypatch.setattr(emb.VoyageEmbeddingProvider, "__init__", explode)

    papers = [{"title": f"T{i}", "abstract": d} for i, d in enumerate(DOCS)]
    result = await embed_corpus(papers)

    assert result.provider == "tfidf-lsa", "must still produce a usable map"
    assert result.degraded is True
    assert "voyage is down" in result.degraded_reason
    assert result.usd == 0.0, "a failed dense call must not be billed"


@pytest.mark.asyncio
async def test_lexical_default_is_free_and_says_what_it_cannot_do(monkeypatch):
    monkeypatch.setattr(emb.settings, "embedding_provider", "tfidf")
    papers = [{"title": f"T{i}", "abstract": d} for i, d in enumerate(DOCS)]
    result = await embed_corpus(papers)

    assert result.provider == "tfidf-lsa"
    assert result.usd == 0.0 and result.tokens == 0
    assert not result.degraded
    assert any("vocabulary" in note for note in result.notes)


# ---------------------------------------------------------------------------
# Integration with the map
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_gap_map_records_which_embedding_produced_it(monkeypatch, voyage):
    from app.science.gapmap import build_gap_map
    from tests.test_gapmap import concept_plane_corpus

    papers = concept_plane_corpus(n=40, hole=None)
    embedding = await embed_corpus(papers)
    result = build_gap_map(papers, "q", embedding)

    assert result["method"]["embedding"].startswith("voyage:")
    assert result["method"]["embedding_is_semantic"] is True
    assert result["method"]["degraded"] is False


def test_gap_map_falls_back_to_lexical_when_given_no_embedding():
    """Tests and scripts call the map directly; that path must keep working."""
    from app.science.gapmap import build_gap_map
    from tests.test_gapmap import concept_plane_corpus

    result = build_gap_map(concept_plane_corpus(n=30, hole=None), "q")
    assert result["method"]["embedding"] == "tfidf-lsa"
    assert result["method"]["embedding_is_semantic"] is False


def test_embedding_result_defaults_are_safe():
    result = EmbeddingResult(vectors=np.zeros((2, 3)), provider="x")
    assert result.tokens == 0 and result.usd == 0.0
    assert result.degraded is False and result.notes == []

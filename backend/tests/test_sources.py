"""Federated search: merge/de-dup, ranking, offline fallback, and routes.

No network: every provider fetcher is monkeypatched.
Run:  cd backend && .venv/bin/python -m pytest -q
"""
import asyncio
import os
import tempfile
import uuid

# Isolated SQLite DB — must be set before the app (and its engine) is imported.
_DB = os.path.join(tempfile.mkdtemp(prefix="lacuna-test-"), "test.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_DB}"
os.environ.setdefault("CORE_API_KEY", "")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.providers import federated, openalex, crossref  # noqa: E402
from app.providers._common import make_paper, strip_tags  # noqa: E402
from app.providers.sources import list_sources  # noqa: E402


def P(source, nid, title, **kw):
    return make_paper(source=source, native_id=nid, title=title, **kw)


FIXTURES = {
    "openalex": [
        P("openalex", "W1", "Graph Neural Networks for Drug Discovery",
          doi="https://doi.org/10.1000/GNN.1", abstract="short", citations=50,
          year=2022, authors="A. One"),
        P("openalex", "W2", "Unrelated Older Work on Molecules", citations=5, year=2005),
    ],
    "semantic_scholar": [
        P("semantic_scholar", "s2a", "Graph neural networks for drug discovery.",
          doi="10.1000/gnn.1", citations=120,
          abstract="A much longer abstract that explains the method in detail " * 3,
          pdf_url="https://example.org/oa.pdf", open_access=True, topics=["Chemistry"]),
    ],
    "arxiv": [
        # No DOI match, but same title (punctuation/case differ) -> merged by title.
        P("arxiv", "2401.1", "GRAPH NEURAL NETWORKS — for drug discovery",
          year=2024, open_access=True, pdf_url="https://arxiv.org/pdf/2401.1"),
        P("arxiv", "2401.2", "A Fresh Preprint Nobody Else Has", year=2026,
          abstract="x" * 120),
    ],
}


def _patch(monkeypatch, data, fail=()):
    def make(sid):
        async def fetch(query, limit):
            if sid in fail:
                raise RuntimeError("down")
            return [dict(p) for p in data.get(sid, [])][:limit]
        return fetch
    for sid in list(federated.FETCHERS):
        monkeypatch.setitem(federated.FETCHERS, sid, make(sid))
    federated.clear_cache()


@pytest.fixture(autouse=True)
def _clear():
    federated.clear_cache()
    yield
    federated.clear_cache()


# --- merge / de-dup ---------------------------------------------------------
def test_merge_dedups_by_doi_then_title():
    pooled = FIXTURES["openalex"] + FIXTURES["semantic_scholar"] + FIXTURES["arxiv"]
    merged = federated.merge(pooled)
    assert len(merged) == 3
    gnn = next(p for p in merged if p["doi"] == "10.1000/gnn.1")
    assert gnn["source"] == "openalex"                      # first seen stays primary
    assert gnn["sources"] == ["openalex", "semantic_scholar", "arxiv"]
    assert gnn["citations"] == 120                          # max
    assert gnn["abstract"].startswith("A much longer")      # longest
    assert gnn["pdf_url"] == "https://example.org/oa.pdf"   # open-access PDF preferred
    assert gnn["open_access"] is True
    assert gnn["external_id"] == "10.1000/gnn.1"            # DOI is the stable id
    assert "Chemistry" in gnn["topics"]


def test_external_id_falls_back_to_prefixed_native_id():
    p = P("doaj", "abc123", "Something")
    assert p["external_id"] == "doaj:abc123"
    assert p["sources"] == ["doaj"] and p["year"] == 0 and p["topics"] == []


def test_short_titles_are_not_merged():
    a, b = P("openalex", "1", "Intro"), P("crossref", "2", "Intro")
    assert len(federated.merge([a, b])) == 2


# --- ranking ----------------------------------------------------------------
def test_rank_prefers_agreement_abstract_and_citations():
    merged = federated.merge(FIXTURES["openalex"] + FIXTURES["semantic_scholar"]
                             + FIXTURES["arxiv"])
    ranked = federated.rank(merged)
    assert ranked[0]["doi"] == "10.1000/gnn.1"
    assert ranked[-1]["title"].startswith("Unrelated Older Work")


# --- federation -------------------------------------------------------------
def test_federated_search_stats_and_failure(monkeypatch):
    _patch(monkeypatch, FIXTURES, fail={"crossref"})
    out = asyncio.run(federated.federated_search("gnn", 10))
    assert out["offline"] is False
    stats = {s["id"]: s for s in out["source_stats"]}
    assert "core" not in stats                              # disabled without a key
    assert stats["crossref"]["ok"] is False and stats["crossref"]["count"] == 0
    assert stats["openalex"] == {**stats["openalex"], "ok": True, "count": 2}
    assert len(out["papers"]) == 3
    assert all("_rank" not in p for p in out["papers"])


def test_source_selection_and_limit(monkeypatch):
    _patch(monkeypatch, FIXTURES)
    out = asyncio.run(federated.federated_search("gnn", 1, ["arxiv", "bogus"]))
    assert [s["id"] for s in out["source_stats"]] == ["arxiv"]
    assert len(out["papers"]) == 1 and out["papers"][0]["source"] == "arxiv"


def test_cache_hits_skip_provider(monkeypatch):
    calls = []

    async def fetch(query, limit):
        calls.append(query)
        return [P("doaj", "1", "A cached open access article")]
    _patch(monkeypatch, {})
    monkeypatch.setitem(federated.FETCHERS, "doaj", fetch)
    asyncio.run(federated.federated_search("q", 5, ["doaj"]))
    asyncio.run(federated.federated_search("q", 5, ["doaj"]))
    assert len(calls) == 1


def test_offline_fallback_when_everything_empty(monkeypatch):
    _patch(monkeypatch, {}, fail={"openalex", "semantic_scholar"})
    out = asyncio.run(federated.federated_search("protein folding", 3))
    assert out["offline"] is True
    assert len(out["papers"]) == 3
    assert all(p["source"] == "arxiv" and p["sources"] == ["arxiv"] for p in out["papers"])
    assert "protein folding" in out["papers"][0]["title"]


def test_arxiv_failure_does_not_inject_sample(monkeypatch):
    from app.providers import arxiv

    class Boom:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): raise RuntimeError("no network")
        async def __aexit__(self, *a): return False
    monkeypatch.setattr(arxiv, "client", lambda *a, **k: Boom())
    assert asyncio.run(arxiv.search_papers("x", 5)) == []


# --- parsers ----------------------------------------------------------------
def test_openalex_abstract_reconstruction():
    inv = {"Graph": [0], "networks": [2], "neural": [1], "work.": [3]}
    assert openalex.reconstruct_abstract(inv) == "Graph neural networks work."


def test_crossref_jats_strip():
    raw = "<jats:title>Abstract</jats:title><jats:p>We &amp; they <jats:italic>study</jats:italic>.</jats:p>"
    assert strip_tags(raw) == "We & they study ."
    data = {"message": {"items": [{"DOI": "10.1/X", "title": ["T x"], "abstract": raw,
                                   "issued": {"date-parts": [[2020, 1]]},
                                   "author": [{"given": "A", "family": "B"}] * 8}]}}
    p = crossref.parse(data)[0]
    assert p["year"] == 2020 and p["doi"] == "10.1/x" and p["authors"].endswith("et al.")


def test_sources_registry():
    ids = [s["id"] for s in list_sources()]
    assert ids == ["openalex", "semantic_scholar", "arxiv", "europepmc", "crossref",
                   "doaj", "core"]
    core = next(s for s in list_sources() if s["id"] == "core")
    assert core["needs_key"] is True and core["enabled"] is False


# --- routes -----------------------------------------------------------------
@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def _token(client):
    r = client.post("/auth/signup", json={"email": f"t{uuid.uuid4().hex[:8]}@example.com",
                                          "password": "pw123456", "name": "T"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_sources_route_no_auth(client):
    r = client.get("/research/sources")
    assert r.status_code == 200
    body = r.json()
    assert len(body) == 7
    assert set(body[0]) == {"id", "name", "short", "description", "homepage",
                            "coverage", "needs_key", "enabled"}


def test_search_route_shape_and_ingest(client, monkeypatch):
    _patch(monkeypatch, FIXTURES)
    h = _token(client)
    r = client.post("/research/search", headers=h,
                    json={"query": "gnn", "limit": 999, "sources": None})
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) == {"papers", "web", "credits", "source_stats", "offline"}
    assert body["offline"] is False and body["web"] == []
    assert body["credits"] == 50 - 3                        # web_search still charged
    assert set(body["source_stats"][0]) == {"id", "count", "ok", "ms"}
    paper = body["papers"][0]
    for k in ("external_id", "title", "authors", "year", "source", "url", "abstract",
              "topics", "doi", "venue", "citations", "pdf_url", "open_access", "sources"):
        assert k in paper

    proj = client.post("/research/projects", headers=h, json={"title": "P"}).json()
    r = client.post("/research/ingest", headers=h,
                    json={"project_id": proj["id"], "papers": body["papers"][:2]})
    assert r.status_code == 200, r.text
    got = client.get(f"/research/projects/{proj['id']}", headers=h).json()
    assert len(got["papers"]) == 2
    assert set(got["papers"][0]) == {"id", "external_id", "title", "authors", "year",
                                     "source", "url", "abstract", "topics"}


def test_search_route_offline(client, monkeypatch):
    _patch(monkeypatch, {})
    h = _token(client)
    r = client.post("/research/search", headers=h,
                    json={"query": "dark matter", "include_web": True})
    body = r.json()
    assert r.status_code == 200 and body["offline"] is True
    assert len(body["papers"]) == 5 and body["web"]


def test_search_limit_clamped():
    from app.schemas import SearchIn
    assert SearchIn(query="x").limit == 12
    assert SearchIn(query="x", limit=500).limit == 40

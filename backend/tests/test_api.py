"""End-to-end checks through the HTTP layer, with Airtable faked out.

The behaviour under test is the contract the product makes with a paying user:
computed steps work without any API key, the power analysis is free, and a
failing model provider costs nothing.
"""
from __future__ import annotations

import random

import pytest
from fastapi.testclient import TestClient

from app import metering, store
from app.auth import get_current_user
from app.main import app
from app.providers.base import ProviderUnavailable


# ---------------------------------------------------------------------------
# A minimal in-memory Airtable
# ---------------------------------------------------------------------------
class MemoryStore:
    def __init__(self):
        self.user = {"id": "recU", "email": "a@b.c", "name": "T", "plan": "researcher",
                     "credits": 5000, "org_id": "", "org_role": "", "created_at": ""}
        self.projects = {"recP": {"id": "recP", "user_id": "recU", "title": "Folding",
                                  "question": "what limits folding rate?", "created_at": ""}}
        self.papers: dict[str, list[dict]] = {"recP": []}
        self.artifacts: dict[str, list[dict]] = {"recP": []}
        self.ledger: list[dict] = []
        self.locks: dict = {}

    async def get_user(self, uid): return dict(self.user) if uid == "recU" else None
    async def get_org(self, oid): return None
    async def update_user(self, uid, **f):
        self.user.update(f)
        return dict(self.user)
    async def update_org(self, oid, **f): return None
    async def get_project(self, pid): return self.projects.get(pid)
    async def list_papers(self, pid): return list(self.papers.get(pid, []))
    async def list_artifacts(self, pid): return list(self.artifacts.get(pid, []))
    async def existing_paper_keys(self, pid): return set()

    async def add_papers(self, pid, papers):
        rows = [{**p, "id": f"rec{len(self.papers[pid]) + i}"} for i, p in enumerate(papers)]
        self.papers[pid].extend(rows)
        return rows

    async def add_artifact(self, pid, kind, payload):
        rec = {"id": f"recA{len(self.artifacts[pid])}", "project_id": pid,
               "kind": kind, "payload": payload, "created_at": ""}
        self.artifacts[pid].append(rec)
        return rec

    async def latest_artifact(self, pid, kind):
        matches = [a for a in self.artifacts.get(pid, []) if a["kind"] == kind]
        return matches[-1] if matches else None

    async def add_ledger_entry(self, **e):
        self.ledger.append(e)
        return e

    async def account_for(self, user):
        return "user", dict(self.user), "recU"

    def balance_lock(self, account_id):
        import asyncio
        return self.locks.setdefault(account_id, asyncio.Lock())


VOCAB = {
    (0.15, 0.15): "kinetics folding intermediate chaperone denatured nucleation barrier",
    (0.85, 0.15): "crystallography diffraction refinement lattice synchrotron phasing",
    (0.15, 0.85): "simulation trajectory forcefield solvent ensemble sampling replica",
    (0.85, 0.85): "spectroscopy resonance shift relaxation coupling dipolar linewidth",
}


def synthetic_papers(n=40, seed=5):
    """A corpus with genuine topical structure, so the map has something to do."""
    import math

    rng = random.Random(seed)
    out = []
    for i in range(n):
        x, y = rng.random(), rng.random()
        weights = [(p, math.exp(-math.dist((x, y), p) / 0.3)) for p in VOCAB]
        total = sum(w for _, w in weights)
        words = []
        for pos, w in weights:
            words += rng.choices(VOCAB[pos].split(), k=round(60 * w / total))
        rng.shuffle(words)
        body = " ".join(words)
        out.append({
            "external_id": f"p{i}", "doi": f"10.1/{i}", "title": f"Study {i}: {body[:40]}",
            "abstract": body, "year": rng.randint(2015, 2024), "source": "openalex",
            "citation_count": rng.randint(0, 90), "venue": "J. Test", "topics": [],
            "sections": {}, "url": f"https://example.org/{i}",
        })
    return out


@pytest.fixture
def mem(monkeypatch):
    memory = MemoryStore()
    for module in (store, metering.store):
        for name in ("get_user", "get_org", "update_user", "update_org", "get_project",
                     "list_papers", "list_artifacts", "add_papers", "add_artifact",
                     "latest_artifact", "add_ledger_entry", "account_for",
                     "balance_lock", "existing_paper_keys"):
            if hasattr(memory, name):
                monkeypatch.setattr(module, name, getattr(memory, name))
    import app.routers.research as research_router
    for name in ("get_project", "list_papers", "list_artifacts", "add_papers",
                 "add_artifact", "latest_artifact", "existing_paper_keys"):
        monkeypatch.setattr(research_router.store, name, getattr(memory, name))

    app.dependency_overrides[get_current_user] = lambda: memory.user
    yield memory
    app.dependency_overrides.clear()


@pytest.fixture
def client(mem):
    return TestClient(app)


# ---------------------------------------------------------------------------
# Public surface
# ---------------------------------------------------------------------------
def test_health_reports_what_is_actually_wired_up():
    body = TestClient(app).get("/health").json()
    assert body["status"] == "ok"
    assert set(body["discovery"]) == {"arxiv", "openalex", "pubmed"}
    assert "reasoning" in body


def test_pricing_quotes_metered_actions_as_a_range_not_a_number():
    body = TestClient(app).get("/billing/pricing").json()
    actions = {a["key"]: a for a in body["actions"]}

    assert actions["power_analysis"]["free"] is True
    assert actions["gap_narrative"]["metered"] is True
    # gap_map is metered because dense embeddings cost tokens. On the lexical
    # default the metered component is zero and the price is the flat fee.
    assert actions["gap_map"]["metered"] is True
    assert actions["gap_map"]["base_credits"] > 0
    # Examples must be sized like real corpora, not a five-paper demo.
    assert any("150" in e["label"] for e in body["examples"])


def test_simulate_endpoint_no_longer_exists():
    """The fabricated-data endpoint must stay deleted."""
    paths = {r.path for r in app.routes if hasattr(r, "methods")}
    assert "/research/simulate" not in paths
    assert "/research/power" in paths


# ---------------------------------------------------------------------------
# The computed path — works with no API key
# ---------------------------------------------------------------------------
def test_power_analysis_is_free_and_needs_no_provider(client, mem):
    before = mem.user["credits"]
    resp = client.post("/research/power", json={
        "test": "two_sample_t", "effect": 0.5, "power": 0.8,
    })
    assert resp.status_code == 200
    body = resp.json()
    assert body["charged"] == 0
    assert mem.user["credits"] == before, "power analysis must never cost credits"
    assert body["result"]["required_n"] == 64
    assert mem.ledger == []


def test_power_analysis_refuses_impossible_parameters(client):
    resp = client.post("/research/power", json={"test": "two_sample_t", "power": 1.5})
    assert resp.status_code == 422


def test_gap_map_computes_and_charges_a_fixed_price(client, mem):
    mem.papers["recP"] = await_papers(mem, synthetic_papers(40))
    before = mem.user["credits"]

    resp = client.post("/research/gaps", json={"project_id": "recP"})
    assert resp.status_code == 200
    body = resp.json()

    result = body["result"]
    assert result["n_papers"] == 40
    assert "method" in result and "null_model" in result
    assert result["method"]["trustworthiness"] >= 0
    # Lexical embeddings by default: no tokens spent, so the charge is exactly
    # the flat fee with no metered component.
    assert body["embedding"]["provider"] == "tfidf-lsa"
    assert body["embedding"]["tokens"] == 0
    assert body["charged"] == metering.base_cost("gap_map", 40)
    assert mem.user["credits"] == before - body["charged"]
    assert mem.ledger[-1]["model"] == ""
    assert mem.ledger[-1]["usd_cost"] == 0.0


def test_gap_map_never_reports_a_confidence_score(client, mem):
    mem.papers["recP"] = await_papers(mem, synthetic_papers(60, seed=9))
    result = client.post("/research/gaps", json={"project_id": "recP"}).json()["result"]
    for region in result.get("voids", []) + result.get("channels", []):
        assert "confidence" not in region
        assert 0 < region["p_value"] <= 0.05


def test_gap_map_refuses_an_empty_corpus(client):
    resp = client.post("/research/gaps", json={"project_id": "recP"})
    assert resp.status_code == 400
    assert "Ingest" in resp.json()["detail"]


def test_project_scoping_hides_other_peoples_work(client, mem):
    mem.projects["recOther"] = {"id": "recOther", "user_id": "recSOMEONE_ELSE",
                                "title": "x", "question": "", "created_at": ""}
    resp = client.post("/research/gaps", json={"project_id": "recOther"})
    assert resp.status_code == 404, "a 403 here would confirm the project exists"


# ---------------------------------------------------------------------------
# The interpreted path — must fail loudly and free
# ---------------------------------------------------------------------------
def test_interpretation_without_a_provider_is_refused_not_faked(client, mem):
    mem.papers["recP"] = await_papers(mem, synthetic_papers(40))
    client.post("/research/gaps", json={"project_id": "recP"})
    before = mem.user["credits"]
    ledger_len = len(mem.ledger)

    resp = client.post("/research/gaps/interpret", json={"project_id": "recP"})

    assert resp.status_code == 503
    assert resp.json()["charged"] == 0
    assert mem.user["credits"] == before, "a failed interpretation must be free"
    assert len(mem.ledger) == ledger_len
    assert "LLM_PROVIDER" in resp.json()["detail"]


def test_provider_failure_mid_call_still_charges_nothing(client, mem, monkeypatch):
    """The exact scenario the old build billed for and papered over."""
    mem.papers["recP"] = await_papers(mem, synthetic_papers(40))
    client.post("/research/gaps", json={"project_id": "recP"})
    before = mem.user["credits"]

    class Exploding:
        async def narrate_gaps(self, *a, **k):
            raise ProviderUnavailable("upstream 500")

    import app.routers.research as research_router
    monkeypatch.setattr(research_router, "get_reasoning_provider", lambda: Exploding())

    resp = client.post("/research/gaps/interpret", json={"project_id": "recP"})
    assert resp.status_code == 503
    assert resp.json()["charged"] == 0
    assert mem.user["credits"] == before


def test_draft_requires_a_computed_gap_map_first(client, mem):
    resp = client.post("/research/draft", json={"project_id": "recP", "format": "grant_aims"})
    assert resp.status_code == 400
    assert "gap map" in resp.json()["detail"]


def test_draft_rejects_an_unknown_format(client):
    resp = client.post("/research/draft", json={"project_id": "recP", "format": "haiku"})
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
def await_papers(mem, papers):
    """Insert papers synchronously into the memory store for test setup."""
    rows = [{**p, "id": f"rec{i}", "project_id": "recP", "full_text": "",
             "fulltext_source": "none", "is_retracted": False}
            for i, p in enumerate(papers)]
    return rows

"""The research loop.

    Discover → Ingest → Map gaps (computed) → Interpret → Hypothesise
             → Design → Test feasibility → Explain → Draft

Two structural changes from the previous version.

**Simulation is gone.** `POST /research/simulate` returned fabricated data that
always confirmed the hypothesis. `POST /research/power` replaces it with an
exact power analysis that is free to run and allowed to conclude the study is
not worth doing.

**Nothing is charged before it succeeds.** Each handler checks affordability,
does the work, and settles afterwards against real token usage. If a step fails
the user pays nothing, which is only possible because the provider no longer
answers failures with canned text.
"""
from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException

from .. import metering, store
from ..auth import get_current_user
from ..providers.discovery import FederatedDiscovery
from ..providers.fulltext import fetch_full_text
from ..providers.llm import active_model, get_reasoning_provider, reasoning_available
from ..schemas import (
    DraftIn,
    ExperimentIn,
    ExplainIn,
    GapIn,
    HypothesisIn,
    IngestIn,
    NarrateIn,
    PowerIn,
    ProjectIn,
    ProjectOut,
    SearchIn,
)
from ..science import analyse_feasibility, build_gap_map, embed_corpus

log = logging.getLogger(__name__)
router = APIRouter(prefix="/research", tags=["research"])

discovery = FederatedDiscovery()

# Full text is fetched concurrently, but politely — these are other people's
# free services and a burst of 200 parallel requests is how a project gets
# blocked for everyone.
_FULLTEXT_CONCURRENCY = 6
MAX_CORPUS = 400


async def _owned_project(user: dict, project_id: str) -> dict:
    project = await store.get_project(project_id)
    if not project or project.get("user_id") != user["id"]:
        # Same response either way: a distinguishable 403 would confirm that a
        # project id exists, which is a slow enumeration of other people's work.
        raise HTTPException(404, "Project not found.")
    return project


def _artifact_map(artifacts: list[dict]) -> dict:
    """Latest payload per kind; artifacts arrive oldest-first."""
    return {a["kind"]: a["payload"] for a in artifacts}


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------
@router.post("/projects", response_model=ProjectOut)
async def create_project(body: ProjectIn, user: dict = Depends(get_current_user)):
    return await store.create_project(
        user_id=user["id"], title=body.title, question=body.question)


@router.get("/projects", response_model=list[ProjectOut])
async def list_projects(user: dict = Depends(get_current_user)):
    return await store.list_projects(user["id"])


@router.get("/projects/{project_id}")
async def get_project(project_id: str, user: dict = Depends(get_current_user)):
    project = await _owned_project(user, project_id)
    papers, artifacts = await asyncio.gather(
        store.list_papers(project_id), store.list_artifacts(project_id)
    )
    # Full text is large and the workspace never renders it; sending it would
    # add megabytes to a request that only needs to draw a list.
    trimmed = [{k: v for k, v in p.items() if k != "full_text"} for p in papers]
    return {
        "id": project["id"],
        "title": project["title"],
        "question": project["question"],
        "papers": trimmed,
        "artifacts": _artifact_map(artifacts),
        "reasoning_available": reasoning_available(),
    }


# ---------------------------------------------------------------------------
# Discover
# ---------------------------------------------------------------------------
@router.post("/search")
async def search(body: SearchIn, user: dict = Depends(get_current_user)):
    await metering.ensure_affordable(user, "literature_search")
    result = await discovery.search(body.query, body.limit)

    if not result["papers"] and result["sources_unavailable"]:
        # Charging for a search that reached nothing would be charging for our
        # own outage.
        raise HTTPException(503, (
            "No literature database responded: "
            f"{', '.join(result['sources_unavailable'])}. Nothing was charged."
        ))

    charge = await metering.settle(user, "literature_search", detail=body.query[:80])
    return {**result, "credits": charge.balance_after, "charged": charge.credits}


# ---------------------------------------------------------------------------
# Ingest
# ---------------------------------------------------------------------------
@router.post("/ingest")
async def ingest(body: IngestIn, user: dict = Depends(get_current_user)):
    project = await _owned_project(user, body.project_id)
    if not body.papers:
        raise HTTPException(400, "No papers to ingest.")

    existing = await store.existing_paper_keys(project["id"])
    fresh, skipped = [], 0
    for paper in body.papers:
        keys = {
            str(paper.get(k, "")).strip().lower()
            for k in ("doi", "external_id") if paper.get(k)
        }
        if keys & existing:
            skipped += 1
            continue
        existing |= keys
        fresh.append(paper)

    if not fresh:
        return {"ingested": 0, "skipped_duplicates": skipped,
                "credits": await metering.current_balance(user),
                "note": "Every selected paper is already in this corpus."}

    current = len(await store.list_papers(project["id"]))
    if current + len(fresh) > MAX_CORPUS:
        raise HTTPException(400, (
            f"That would take the corpus past {MAX_CORPUS} papers. Split the "
            "question into separate projects — a map spanning several subfields "
            "projects badly and its voids stop meaning anything."
        ))

    await metering.ensure_affordable(user, "paper_ingest", units=len(fresh))

    fetched = 0
    if body.fetch_full_text:
        await metering.ensure_affordable(user, "fulltext_fetch", units=len(fresh))
        semaphore = asyncio.Semaphore(_FULLTEXT_CONCURRENCY)

        async def enrich(paper: dict) -> dict:
            async with semaphore:
                try:
                    return {**paper, **await fetch_full_text(paper)}
                except Exception as exc:
                    log.warning("full text failed for %s: %s", paper.get("title", "")[:60], exc)
                    return paper

        fresh = list(await asyncio.gather(*(enrich(p) for p in fresh)))
        fetched = sum(1 for p in fresh if p.get("full_text"))

    stored = await store.add_papers(project["id"], fresh)

    charge = await metering.settle(
        user, "paper_ingest", units=len(stored), detail=f"{len(stored)} papers")
    if fetched:
        charge = await metering.settle(
            user, "fulltext_fetch", units=fetched, detail=f"{fetched} full texts")

    return {
        "ingested": len(stored),
        "skipped_duplicates": skipped,
        "full_text_retrieved": fetched,
        "total_papers": current + len(stored),
        "credits": charge.balance_after,
    }


# ---------------------------------------------------------------------------
# Map the gaps — computed, no model involved
# ---------------------------------------------------------------------------
@router.post("/gaps")
async def gaps(body: GapIn, user: dict = Depends(get_current_user)):
    project = await _owned_project(user, body.project_id)
    papers = await store.list_papers(project["id"])
    if not papers:
        raise HTTPException(400, "Ingest some papers first.")

    await metering.ensure_affordable(user, "gap_map", units=len(papers))

    # Embedding is network I/O when dense vectors are configured, so it runs on
    # the event loop; the geometry that follows is pure CPU and goes to a thread.
    # Doing both in a thread would block a worker on a socket for no reason.
    embedding = await embed_corpus(papers)
    result = await asyncio.to_thread(
        build_gap_map, papers, project.get("question") or project["title"], embedding)

    await store.add_artifact(project["id"], "gap_map", result)

    # Dense embeddings cost real money; the lexical default costs nothing and
    # `usd_override` is 0.0, so the charge collapses to the flat fee.
    charge = await metering.settle(
        user, "gap_map", units=len(papers),
        usage=metering.Usage(
            model=embedding.provider if embedding.usd else "",
            usd_override=embedding.usd,
            calls=1 if embedding.usd else 0,
        ),
        detail=f"{len(papers)} papers · {embedding.provider}")
    return {
        "result": result,
        "credits": charge.balance_after,
        "charged": charge.credits,
        "embedding": {
            "provider": embedding.provider,
            "degraded": embedding.degraded,
            "degraded_reason": embedding.degraded_reason,
            "tokens": embedding.tokens,
        },
    }


@router.post("/gaps/interpret")
async def interpret_gaps(body: NarrateIn, user: dict = Depends(get_current_user)):
    project = await _owned_project(user, body.project_id)
    gap_map = await store.latest_artifact(project["id"], "gap_map")
    if not gap_map:
        raise HTTPException(400, "Compute the gap map first.")
    payload = gap_map["payload"]
    if not (payload.get("voids") or payload.get("channels")):
        raise HTTPException(400, (
            "There are no significant voids to interpret. "
            f"{payload.get('interpretation', '')}"
        ))

    papers = await store.list_papers(project["id"])
    provider = get_reasoning_provider()
    corpus_chars = sum(len(p.get("abstract") or "") for p in papers)
    await metering.ensure_affordable(
        user, "gap_narrative", estimated_input_chars=corpus_chars)

    result, usage = await provider.narrate_gaps(
        project.get("question") or project["title"], payload, papers)

    await store.add_artifact(project["id"], "gap_narrative", result)
    charge = await metering.settle(user, "gap_narrative", usage=usage)
    return {
        "result": result,
        "credits": charge.balance_after,
        "charged": charge.credits,
        "usage": charge.breakdown,
    }


# ---------------------------------------------------------------------------
# Hypotheses
# ---------------------------------------------------------------------------
@router.post("/hypotheses")
async def hypotheses(body: HypothesisIn, user: dict = Depends(get_current_user)):
    project = await _owned_project(user, body.project_id)
    gap_map = await store.latest_artifact(project["id"], "gap_map")
    if not gap_map:
        raise HTTPException(400, "Compute the gap map first.")

    voids = gap_map["payload"].get("voids", []) + gap_map["payload"].get("channels", [])
    if not voids:
        raise HTTPException(400, "No significant void to build a hypothesis on.")
    gap = next((v for v in voids if v["id"] == body.void_id), voids[0])

    papers = await store.list_papers(project["id"])
    bordering = [papers[i] for i in gap.get("bordering_paper_indices", [])
                 if 0 <= i < len(papers)] or papers

    provider = get_reasoning_provider()
    await metering.ensure_affordable(
        user, "hypothesis_gen",
        estimated_input_chars=sum(len(p.get("abstract") or "") for p in bordering))

    result, usage = await provider.generate_hypotheses(
        project.get("question") or project["title"], gap, bordering)
    result["void_id"] = gap["id"]

    await store.add_artifact(project["id"], "hypothesis_gen", result)
    charge = await metering.settle(user, "hypothesis_gen", usage=usage)
    return {"result": result, "credits": charge.balance_after,
            "charged": charge.credits, "usage": charge.breakdown}


# ---------------------------------------------------------------------------
# Experiment design
# ---------------------------------------------------------------------------
@router.post("/experiment")
async def experiment(body: ExperimentIn, user: dict = Depends(get_current_user)):
    project = await _owned_project(user, body.project_id)
    papers = await store.list_papers(project["id"])
    provider = get_reasoning_provider()
    await metering.ensure_affordable(
        user, "experiment_design",
        estimated_input_chars=sum(len(p.get("abstract") or "") for p in papers[:40]))

    result, usage = await provider.design_experiment(
        body.hypothesis,
        {"question": project.get("question"), "papers": papers[:40]})

    # Run the power analysis straight away with the design's own parameters. It
    # is free, and the sample size is the first thing a reviewer looks for.
    try:
        result["feasibility"] = analyse_feasibility(
            test=result.get("statistical_test", "two_sample_t"),
            effect=float(result.get("expected_effect_size") or 0.5),
            comparisons=int(result.get("planned_comparisons") or 1),
            attrition=float(result.get("expected_attrition") or 0.0),
        )
    except (ValueError, TypeError) as exc:
        result["feasibility"] = {"error": f"Could not size this design: {exc}"}

    await store.add_artifact(project["id"], "experiment_design", result)
    charge = await metering.settle(user, "experiment_design", usage=usage)
    return {"result": result, "credits": charge.balance_after,
            "charged": charge.credits, "usage": charge.breakdown}


# ---------------------------------------------------------------------------
# Feasibility — free, and allowed to say no
# ---------------------------------------------------------------------------
@router.post("/power")
async def power(body: PowerIn, user: dict = Depends(get_current_user)):
    """Exact power analysis. Costs nothing, deliberately and permanently.

    This is the honest replacement for the old `/simulate`, which invented a
    dataset. It is free because it is pure arithmetic on the user's own
    assumptions — charging for it would be rent, and its value here is that
    people run it constantly, including on studies they then decide to drop.
    """
    try:
        report = analyse_feasibility(
            test=body.test, effect=body.effect, power=body.power, alpha=body.alpha,
            two_sided=body.two_sided, groups=body.groups, comparisons=body.comparisons,
            cost_per_unit=body.cost_per_unit, budget=body.budget, attrition=body.attrition,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    if body.save and body.project_id:
        project = await _owned_project(user, body.project_id)
        await store.add_artifact(project["id"], "power_analysis", report)

    return {"result": report, "credits": await metering.current_balance(user),
            "charged": 0}


# ---------------------------------------------------------------------------
# Explain and draft
# ---------------------------------------------------------------------------
@router.post("/explain")
async def explain(body: ExplainIn, user: dict = Depends(get_current_user)):
    project = await _owned_project(user, body.project_id)
    artifacts = await store.list_artifacts(project["id"])
    if not artifacts:
        raise HTTPException(400, "Run at least the gap map first.")

    provider = get_reasoning_provider()
    await metering.ensure_affordable(user, "explain_findings", estimated_input_chars=8000)
    result, usage = await provider.explain_findings(
        [a["payload"] for a in artifacts])

    await store.add_artifact(project["id"], "explain_findings", result)
    charge = await metering.settle(user, "explain_findings", usage=usage)
    return {"result": result, "credits": charge.balance_after,
            "charged": charge.credits, "usage": charge.breakdown}


_DRAFT_FORMATS = {"grant_aims", "related_work", "prereg"}


@router.post("/draft")
async def draft(body: DraftIn, user: dict = Depends(get_current_user)):
    if body.format not in _DRAFT_FORMATS:
        raise HTTPException(422, f"format must be one of {sorted(_DRAFT_FORMATS)}")

    project = await _owned_project(user, body.project_id)
    papers, artifacts = await asyncio.gather(
        store.list_papers(project["id"]), store.list_artifacts(project["id"])
    )
    latest = _artifact_map(artifacts)
    if "gap_map" not in latest:
        raise HTTPException(400, "Compute the gap map before drafting a document.")

    provider = get_reasoning_provider()
    await metering.ensure_affordable(user, "draft_output", estimated_input_chars=20000)
    result, usage = await provider.draft_output(
        body.format, project.get("question") or project["title"], papers, latest)

    result["disclosure"] = _disclosure(body.format)
    await store.add_artifact(project["id"], "draft_output", result)
    charge = await metering.settle(user, "draft_output", detail=body.format, usage=usage)
    return {"result": result, "credits": charge.balance_after,
            "charged": charge.credits, "usage": charge.breakdown}


def _disclosure(fmt: str) -> dict:
    """What the author has to know before this text goes anywhere.

    The previous build put a one-line "you are the author of record" note at the
    bottom of a grant draft and considered the matter closed. Funders have been
    tightening rules on AI-assisted and AI-generated applications, and the
    penalties land on the applicant, not on the tool.
    """
    common = [
        "You are the author of record. Every claim, citation and number here is "
        "yours to verify before submission.",
        "Check each citation against the original paper. Indices were validated "
        "against your corpus, but whether a paper supports the sentence it is "
        "attached to is a judgement only you can make.",
        "The gap analysis is a density measurement over the corpus you ingested. "
        "It is evidence about your search, not proof that a question is unexplored.",
    ]
    specific = {
        "grant_aims": [
            "Funder policy on AI-assisted preparation changes often and varies by "
            "agency and programme. Check the current NIH and NSF guidance, and "
            "your institution's own policy, before submitting text drafted here.",
            "Some funders require disclosure of AI assistance. Some restrict it "
            "outright. Confirm which applies to your call.",
        ],
        "prereg": [
            "A preregistration is a commitment made before you look at the data. "
            "Read every line as your own hypothesis, not a suggestion to accept.",
            "Where a sample size appears, confirm it against the power analysis "
            "and the effect size you can actually defend.",
        ],
        "related_work": [
            "Related-work sections are read by the authors you cite. Confirm you "
            "have characterised each paper's contribution the way its authors would.",
        ],
    }
    return {"must_verify": common + specific.get(fmt, []),
            "ai_assisted": True, "format": fmt}


# ---------------------------------------------------------------------------
# Errors from the provider layer become clean HTTP responses
# ---------------------------------------------------------------------------
@router.get("/capabilities")
async def capabilities():
    """What this deployment can currently do. The UI disables the rest."""
    from ..config import get_settings as _s
    return {
        "reasoning": reasoning_available(),
        "provider": _s().llm_provider if reasoning_available() else None,
        "model": active_model(),
        "discovery": [p.name for p in discovery.providers],
        "computed_always_available": ["gap_map", "power_analysis"],
        "note": (
            "Discovery, the gap map and the power analysis are computed locally "
            "and need no API key. Only the written interpretation requires a "
            "reasoning provider."
        ),
    }

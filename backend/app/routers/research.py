"""The research loop: discover → ingest → map gaps → hypothesize → design →
simulate → explain. Each step is metered against the user's credit balance and
persisted as an artifact on the project."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..billing import charge
from ..database import get_db
from ..models import Artifact, Paper, Project, User
from ..providers import ArxivProvider, get_reasoning_provider, get_search_provider
from ..schemas import (
    DraftIn, ExperimentIn, ExplainIn, GapIn, HypothesisIn, IngestIn,
    ProjectIn, ProjectOut, SearchIn, SimulateIn,
)

router = APIRouter(prefix="/research", tags=["research"])

arxiv = ArxivProvider()


def _project(db: Session, user: User, project_id: int) -> Project:
    proj = db.get(Project, project_id)
    if not proj or proj.user_id != user.id:
        raise HTTPException(404, "Project not found.")
    return proj


def _latest(db: Session, project_id: int, kind: str) -> dict | None:
    a = (
        db.query(Artifact)
        .filter(Artifact.project_id == project_id, Artifact.kind == kind)
        .order_by(Artifact.id.desc())
        .first()
    )
    return a.payload if a else None


def _save(db: Session, project_id: int, kind: str, payload: dict) -> None:
    db.add(Artifact(project_id=project_id, kind=kind, payload=payload))
    db.commit()


# --- Projects ---
@router.post("/projects", response_model=ProjectOut)
def create_project(body: ProjectIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = Project(user_id=user.id, title=body.title, question=body.question)
    db.add(proj)
    db.commit()
    db.refresh(proj)
    return proj


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.query(Project).filter(Project.user_id == user.id).order_by(Project.id.desc()).all()


@router.get("/projects/{project_id}")
def get_project(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _project(db, user, project_id)
    return {
        "id": proj.id, "title": proj.title, "question": proj.question,
        "papers": [
            {"id": p.id, "external_id": p.external_id, "title": p.title,
             "authors": p.authors, "year": p.year, "source": p.source,
             "url": p.url, "abstract": p.abstract, "topics": p.topics}
            for p in proj.papers
        ],
        "artifacts": {a.kind: a.payload for a in
                      sorted(proj.artifacts, key=lambda x: x.id)},
    }


# --- Discover ---
@router.post("/search")
async def search(body: SearchIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    charge(db, user, "web_search", detail=body.query[:80])
    papers = await arxiv.search_papers(body.query, body.limit)
    web = []
    if body.include_web:
        web = await get_search_provider().search_web(body.query, body.limit)
    return {"papers": papers, "web": web, "credits": user.credits}


# --- Ingest chosen papers into a project ---
@router.post("/ingest")
def ingest(body: IngestIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _project(db, user, body.project_id)
    if not body.papers:
        raise HTTPException(400, "No papers to ingest.")
    charge(db, user, "paper_ingest", quantity=len(body.papers),
           detail=f"{len(body.papers)} papers")
    for p in body.papers:
        db.add(Paper(
            project_id=proj.id, external_id=p.get("external_id", ""),
            title=p.get("title", ""), authors=p.get("authors", ""),
            year=p.get("year", 0), source=p.get("source", "arxiv"),
            url=p.get("url", ""), abstract=p.get("abstract", ""),
            topics=p.get("topics", []),
        ))
    db.commit()
    db.refresh(proj)
    return {"ingested": len(body.papers), "credits": user.credits,
            "total_papers": len(proj.papers)}


def _papers_as_dicts(proj: Project) -> list[dict]:
    return [
        {"external_id": p.external_id, "title": p.title, "abstract": p.abstract,
         "year": p.year, "topics": p.topics}
        for p in proj.papers
    ]


# --- Map gaps ---
@router.post("/gaps")
async def gaps(body: GapIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _project(db, user, body.project_id)
    if not proj.papers:
        raise HTTPException(400, "Ingest some papers first.")
    charge(db, user, "gap_analysis", detail=proj.title[:60])
    result = await get_reasoning_provider().map_gaps(proj.question or proj.title, _papers_as_dicts(proj))
    _save(db, proj.id, "gap_analysis", result)
    return {"result": result, "credits": user.credits}


# --- Hypotheses ---
@router.post("/hypotheses")
async def hypotheses(body: HypothesisIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _project(db, user, body.project_id)
    gap = _latest(db, proj.id, "gap_analysis")
    if not gap:
        raise HTTPException(400, "Map gaps first.")
    charge(db, user, "hypothesis_gen", detail=proj.title[:60])
    result = await get_reasoning_provider().generate_hypotheses(
        proj.question or proj.title, _papers_as_dicts(proj), gap)
    _save(db, proj.id, "hypothesis_gen", result)
    return {"result": result, "credits": user.credits}


# --- Experiment design ---
@router.post("/experiment")
async def experiment(body: ExperimentIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _project(db, user, body.project_id)
    charge(db, user, "experiment_design", detail=body.hypothesis[:60])
    result = await get_reasoning_provider().design_experiment(
        body.hypothesis, {"question": proj.question, "papers": _papers_as_dicts(proj)})
    _save(db, proj.id, "experiment_design", result)
    return {"result": result, "credits": user.credits}


# --- Simulation ---
@router.post("/simulate")
async def simulate(body: SimulateIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _project(db, user, body.project_id)
    charge(db, user, "simulation_run", detail=proj.title[:60])
    result = await get_reasoning_provider().run_simulation(body.experiment)
    _save(db, proj.id, "simulation_run", result)
    return {"result": result, "credits": user.credits}


# --- Explain ---
@router.post("/explain")
async def explain(body: ExplainIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _project(db, user, body.project_id)
    charge(db, user, "explain_findings", detail=proj.title[:60])
    artifacts = [a.payload for a in sorted(proj.artifacts, key=lambda x: x.id)]
    result = await get_reasoning_provider().explain_findings(artifacts)
    _save(db, proj.id, "explain_findings", result)
    return {"result": result, "credits": user.credits}

# --- Draft a document (Output Mode) ---
_DRAFT_FORMATS = {"grant_aims", "related_work", "prereg"}


@router.post("/draft")
async def draft(body: DraftIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if body.format not in _DRAFT_FORMATS:
        raise HTTPException(422, f"format must be one of {sorted(_DRAFT_FORMATS)}")
    proj = _project(db, user, body.project_id)
    if not any(a.kind == "gap_analysis" for a in proj.artifacts):
        raise HTTPException(400, "Run at least the gap analysis before drafting a document.")
    charge(db, user, "draft_output", detail=f"{body.format} · {proj.title[:40]}")
    papers = [
        {"external_id": p.external_id, "title": p.title, "authors": p.authors or "",
         "year": p.year, "source": p.source, "abstract": (p.abstract or "")[:400]}
        for p in proj.papers
    ]
    latest = {}
    for a in sorted(proj.artifacts, key=lambda x: x.id):
        latest[a.kind] = a.payload  # last one of each kind wins
    result = await get_reasoning_provider().draft_output(
        body.format, proj.question or proj.title, papers, latest)
    _save(db, proj.id, "draft_output", result)
    return {"result": result, "credits": user.credits}

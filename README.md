# Lacuna — the AI research partner

Not a search engine. A partner that reads the literature, maps the **gaps** between
what's known, turns them into testable hypotheses, designs experiments, simulates
results, and explains the findings — metered by a transparent credit ("token") model.

This is a runnable MVP scaffold: a real FastAPI backend and a modular React frontend.
The discovery (arXiv) and reasoning (Claude) pieces are **pluggable providers** with
working offline stubs, so the whole product runs with zero API keys — then goes live
when you add them.

```
research-partner/
├── backend/     FastAPI · SQLite · credit billing · provider layer
└── frontend/    React (Vite) · modular · the "frontier atlas" design system
```

## The research loop

`Discover → Ingest → Map gaps → Hypothesize → Design → Simulate → Explain → Draft`

Each step is a metered API call, persisted as an artifact on a project, and rendered
in the workspace. The gap map and simulation are interactive SVG visualizations.

**Output Mode** (the final step) turns the whole project into a fundable document —
an NSF-style Specific Aims page, a Related Work section, or a preregistration —
grounded in the ingested corpus, with copy/download as Markdown. 25 credits.

## Quick start

### 1. Backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                 # runs fine as-is (offline stubs)
python seed.py                                        # creates demo@lacuna.ai / research
uvicorn app.main:app --reload                         # http://localhost:8000  (docs at /docs)
```

### 2. Frontend

```bash
cd frontend
npm install
cp .env.example .env                                  # points at http://localhost:8000
npm run dev                                            # http://localhost:5173
```

Open http://localhost:5173, sign in with **demo@lacuna.ai / research** (or sign up
fresh for 50 free credits), create a project, search a topic, ingest a few papers,
and run the loop.

## Going live (swap the stubs)

Everything below is off by default. Edit `backend/.env`:

**Real reasoning via Claude**
```bash
pip install anthropic
# .env
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
```
The reasoning provider asks Claude for strict JSON at each step and falls back to
the stub shape on any error, so the API never 500s.

**Open literature sources (federated search)**

Discover queries these open scholarly APIs in parallel, merges results (DOI first,
then normalized title), ranks them, and shows which sources found each paper:
OpenAlex, Semantic Scholar, Crossref, Europe PMC (PubMed + bioRxiv/medRxiv
preprints), arXiv, DOAJ — all keyless — plus CORE (free key). Each source has a
6-second budget; a slow or rate-limited one is reported "unavailable" for that
search rather than stalling it. With no network, an offline sample keeps the demo working.

```bash
# .env — all optional
OPENALEX_MAILTO=            # joins OpenAlex's faster "polite pool"
CROSSREF_MAILTO=            # same for Crossref
SEMANTIC_SCHOLAR_API_KEY=   # avoids frequent HTTP 429s without a key
CORE_API_KEY=               # enables CORE (free at core.ac.uk)
```

Backend tests: `cd backend && .venv/bin/pip install pytest && .venv/bin/python -m pytest -q tests`

**Real web search (Google via SerpAPI)**
```bash
# .env
SEARCH_PROVIDER=serpapi
SERPAPI_KEY=...
```
arXiv is already live and free — no key needed. When the machine has no network it
falls back to a small offline sample so the demo always works.

> On scraping: use official APIs where they exist and respect each site's terms of
> service and robots.txt. The `SearchProvider` interface is where you'd add any
> compliant crawler.

## The money model

Credit-based, defined in `backend/app/config.py` and served at `GET /billing/pricing`
so the UI always quotes true costs.

- **Actions** cost fixed credits (e.g. ingest a paper = 2, map gaps = 10, simulate = 15).
- **Plans** grant a monthly allowance (Explorer / Researcher / Lab).
- **Top-ups** are one-time credit bundles.

Payments are **mocked** — the `/billing/topup` endpoint just grants credits. Wire
Stripe (or similar) there for production, and record the real transaction alongside
the ledger entry.

Example: "data from 5 papers" = 5 × 2 = **10 credits**; the full loop on those 5
papers ≈ **60 credits**.

## Architecture notes

- **Provider layer** (`backend/app/providers/`) — `base.py` defines the interfaces;
  each capability (discovery, search, reasoning) has a stub + real implementation.
  Swap without touching the API layer.
- **Billing** (`billing.py`) — the single place credits move; every change is written
  to an auditable ledger.
- **Frontend** — modular pages/components; the three visualizations
  (`Constellation`, `GapMap`, `SimChart`) are self-contained and dependency-free.

## Production hardening (not done here)

Real payment processing, refresh tokens / token rotation, rate limiting, background
jobs for long reasoning/simulation runs, Postgres instead of SQLite, retrieval over
full paper text (not just abstracts), and per-source scraping compliance.

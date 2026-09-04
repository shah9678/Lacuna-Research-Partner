# Lacuna — computed research gap mapping

Measures publication density across a corpus you assemble, tests every empty
region against a spatially-random null, and reports only the holes that are
emptier than chance would produce — each with a p-value.

Then, and only then, a language model reads the papers bordering a surviving
void and explains what is missing.

```
research-partner/
├── backend/     FastAPI · Airtable · computed gap detection · metered billing
│   └── app/science/    the part that makes this a product and not a wrapper
└── frontend/    React (Vite)
```

## The one idea

Most tools in this category ask a language model where the research gaps are.
A language model does not know, and asked anyway it will answer fluently and
confidently for any corpus in any field.

So the model is never asked. **Geometry finds the gaps; the model explains them.**

| Computed ⚙ | Interpreted |
|---|---|
| Discovery, deduplication, full text | What the bordering papers actually say |
| Embedding, projection, density | Why a region might be empty |
| Significance testing, p-values | Hypotheses and experiment design |
| Power and feasibility analysis | Document drafting |
| Deterministic · no API key · reproducible | Metered on tokens · Claude or GPT |

If the reasoning provider is unavailable, the computed half still runs and the
interpreted half returns a clear error. It never substitutes canned text.

## How a gap is actually found

1. **Assemble a corpus** — arXiv, OpenAlex and PubMed queried concurrently and
   deduplicated by DOI and title fingerprint. Duplicates matter: the same paper
   from three sources puts three points where one belongs, manufacturing a dense
   cluster and a fake void beside it.
2. **Embed** — title, abstract, and the limitations/future-work sections of
   open-access full text, because that is where authors write down what they
   could not do. Two providers, and the choice matters more than any other
   setting: see [Embeddings](#embeddings) below.
3. **Project** — classical MDS (Torgerson) on cosine distance. Deterministic, so
   the map does not move under the user between runs.
4. **Check the projection** — `trustworthiness` measures how much 2D preserved
   the high-dimensional neighbourhoods. Below 0.55 the map is refused outright,
   because empty space on an untrustworthy projection is an artefact.
5. **Estimate density** — Gaussian KDE, with the kernel set from the median
   nearest-neighbour distance rather than Scott's rule. Scott's rule minimises
   error for *estimating* a density, which oversmooths for *resolving a hole* in
   one: at n≈70 it smooths straight over a void three times the typical spacing.
6. **Mask to the convex hull** — the empty space outside the literature is the
   edge of the map, not a discovery. Only interior voids count.
7. **Test against a null** — 99 simulations of uniformly scattered papers in the
   same hull, at the same bandwidth. Any point pattern has a sparsest 20%, so a
   percentile threshold manufactures gaps out of nothing. The test statistic is
   the largest connected sparse area, which handles multiplicity across the map.
8. **Report honestly** — surviving voids get a p-value; the map reports its
   **detection limit**, the smallest void this corpus could have resolved.

Step 8 is the part that matters commercially. "We found nothing" and "anything
here is too small for us to see" are different answers, and a tool that conflates
them is lying by omission.

### It is allowed to find nothing

A corpus with no hole in it returns no voids. Measured type-I error against the
uniform null is 0.017 / 0.083 / 0.050 at n = 40 / 70 / 120, against a nominal
α = 0.05 — see `tests/test_gapmap.py::test_type_one_error_is_calibrated`.

## Embeddings

The geometry is only as good as the distances fed into it, so this is the
highest-leverage switch in the system.

| | `tfidf` (default) | `voyage` |
|---|---|---|
| Basis | Word overlap (TF-IDF + LSA) | Semantic meaning |
| Cost | Free | Metered, passed through |
| Keys | None | `VOYAGE_API_KEY` |
| Deterministic | Yes | Yes (cached) |
| Sees synonymy | **No** | Yes |

TF-IDF is lexical. It cannot tell that *"we increased the sample size to improve
statistical power"* and *"the cohort magnitude was enlarged to raise detection
sensitivity"* say the same thing — it scores that pair below 0.5 similarity
(`tests/test_embeddings.py::test_tfidf_cannot_see_synonymy`). Those two papers
land far apart, and **the space between them becomes a void that is purely
linguistic.** On a corpus spanning communities with different jargon — which is
most interdisciplinary questions, and most of the interesting ones — that is the
common case rather than an edge case.

Turning on dense embeddings fixes it:

```bash
pip install voyageai
# backend/.env
EMBEDDING_PROVIDER=voyage
VOYAGE_API_KEY=...
```

Three things make this cheap to run:

- **Content-hash caching.** Vectors are a pure function of (model, text), so the
  same paper is never paid for twice. Re-mapping after ingesting five more
  papers costs five embeddings, not the whole corpus.
- **Token-aware batching.** Requests respect both the 128-document ceiling and a
  per-request token budget, sequentially rather than in a burst.
- **Documents are capped** at 12k characters — the front matter and the
  admissions, not the whole methods section.

The map always states which provider produced it, and a failed dense call
**degrades loudly**: the map still renders from lexical distances, but the
response carries `degraded: true` with a reason and the UI shows an amber
banner. Silently downgrading would be the same class of dishonesty as the canned
text this rewrite removed.

## Feasibility, not simulation

There is no simulation feature. An earlier version generated a "plausible
simulated dataset" whose two hardcoded curves confirmed the hypothesis for every
input in every field.

What replaced it answers the question a reviewer actually asks: exact power
analysis on noncentral distributions — required sample size, the effect your
budget can detect, Bonferroni correction, attrition inflation, and a verdict that
is allowed to say *don't run this study*.

Every value is cross-checked against R's `pwr` in `tests/test_power.py`:

| Test | Effect | Required n | R `pwr` |
|---|---|---|---|
| two-sample t | d = 0.5 | 64 | 64 |
| two-sample t | d = 0.2 | 394 | 394 |
| paired t | d = 0.5 | 34 | 34 |
| correlation | r = 0.3 | 85 | 85 |
| two proportions | h = 0.5 | 63 | 63 |
| one-way ANOVA (k=3) | f = 0.25 | 53 | 53 |

It is **free at any volume, permanently.** It costs nothing to serve, it is the
fastest way to earn a researcher's trust, and people should run it on studies
they then decide to drop.

## Quick start

### 1. Airtable

Create a personal access token at <https://airtable.com/create/tokens> with
`data.records:read`, `data.records:write`, `schema.bases:read` and
`schema.bases:write`.

```bash
cd backend
python -m venv .venv && source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                 # fill in AIRTABLE_API_KEY

python setup_airtable.py --create-base               # or set AIRTABLE_BASE_ID yourself
python setup_airtable.py                             # create/patch tables
python seed.py                                       # demo account, generated password
```

`setup_airtable.py` is safe to re-run: it adds missing tables and fields and
never deletes anything.

### 2. Backend

```bash
uvicorn app.main:app --reload        # http://localhost:8000  (docs at /docs)
```

### 3. Frontend

```bash
cd frontend && npm install
cp .env.example .env
npm run dev                          # http://localhost:5173
```

### 4. Optional: written interpretation

Either provider works. They share every prompt and every response schema —
`BaseReasoningProvider` owns those, and a vendor subclass supplies nothing but
the transport — so switching changes *who answers*, not what is asked.

```bash
# backend/.env — Claude
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-sonnet-5
```

```bash
# backend/.env — GPT
LLM_PROVIDER=openai
OPENAI_API_KEY=sk-proj-...      # CHATGPT_API_KEY is accepted as an alias
OPENAI_MODEL=gpt-5
```

There is no automatic failover between vendors. If the selected provider is
down, that is what the user is told: quietly answering with a different model
would make the output unreproducible and the charge unexplainable.

> **An OpenAI API balance is not a ChatGPT subscription.** Plus and Pro cover
> chatgpt.com; the API is billed separately and a key with no credits returns
> `429 insufficient_quota`. The provider detects that specific failure and says
> so, rather than surfacing a raw HTTP error.

Without this the app still searches, ingests, maps gaps and runs power analyses.
The interpretation steps return a clear 503 and charge nothing.

## Pricing model

**Charge for the thinking, not the reading.**

The previous model charged 2 credits per paper ingested and a flat 10 to map
gaps. That taxed the behaviour that makes the product good — big corpora — and
under-charged the one step whose cost scales without bound. At 100 full-text
papers a flat 10 credits (≈ $0.29) lost money against ~$2.40 of input tokens.

- **Discovery and ingestion are near-free** (0.2 credits/paper). A bigger corpus
  is a better map and a stickier account, and it costs us bandwidth, not tokens.
- **Deterministic compute is fixed-price**, because it is fixed-cost.
- **Power analysis is free.**
- **LLM steps are metered** on the tokens actually consumed, at a 4× markup over
  a single billing rate — a structural 75% gross margin that holds at 5 papers
  or 500. Dense embeddings are metered the same way, so `gap_map` costs its flat
  fee and nothing more on the lexical default.
- **The rate does not vary by model.** One action costs the same number of
  credits whichever vendor answers. Pricing per model made two users running the
  identical step see different invoices, and made adding a provider a pricing
  change. The rate is set at or above what any supported model costs, so the
  margin is a floor. Revisit it before launch if a materially pricier model
  becomes the default.
- Every metered ledger entry records input tokens, output tokens, the model and
  the dollar cost, so any charge can be audited after the fact.

Nothing is charged before it succeeds. `ensure_affordable` checks the balance,
the work runs, and `settle` debits against real usage. A failure costs the user
nothing — which is only honest because the provider no longer answers failures
with canned text.

Credits roll over on paid plans.

## Tests

```bash
cd backend
python -m pytest        # 110 tests
ruff check .            # lint
```

Worth reading rather than just running — several encode the specific defects
this rewrite removed:

- `test_gapmap.py::test_type_one_error_is_calibrated` — the detector's false-positive rate against its own null
- `test_gapmap.py::test_detects_holes_far_more_often_than_it_invents_them` — power vs specificity on corpora with a hole carved at a known coordinate
- `test_gapmap.py::test_filling_the_hole_closes_the_void` — publish into the gap and it stops being one
- `test_gapmap.py::test_no_fabricated_confidence_anywhere` — locks out the invented confidence scores
- `test_power.py::test_sample_size_matches_r_pwr` — external cross-check
- `test_metering.py::test_failure_before_settle_leaves_the_balance_untouched` — charge-on-success
- `test_api.py::test_simulate_endpoint_no_longer_exists` — keeps the fabricated-data endpoint deleted
- `test_providers_llm.py::test_both_providers_derive_from_the_same_base` — neither vendor may override a shared prompt
- `test_providers_llm.py::test_schemas_satisfy_openai_strict_mode` — catches a schema that would 400 on OpenAI but pass on Anthropic
- `test_metering.py::test_the_same_action_costs_the_same_whichever_vendor_answers` — pins model-independent billing
- `test_embeddings.py::test_tfidf_cannot_see_synonymy` — demonstrates the limitation that justifies the dense provider
- `test_embeddings.py::test_dense_failure_degrades_loudly_not_silently` — a failed Voyage call must announce itself
- `test_embeddings.py::test_cache_means_the_same_paper_is_never_paid_for_twice` — the cost control that makes dense embeddings affordable

## Known limits

Stated here rather than discovered later:

- **Airtable has no atomic increment.** A credit balance is read, modified and
  written back. `store.balance_lock()` serialises that within one process, but
  two workers behind a load balancer still race. Real revenue at that scale
  needs balances in a store with atomic increments, with Airtable kept for the
  corpus. Airtable also caps at 5 req/s per base and ~100k records; a 200-paper
  project is 200 records.
- **Payments are not wired up.** `/billing/topup` grants credits without charging
  and is disabled when `ENVIRONMENT=production`.
- **The default embedding is lexical.** See [Embeddings](#embeddings). Turn on
  `EMBEDDING_PROVIDER=voyage` for any corpus spanning communities with different
  jargon; the default is free, not best.
- **The embedding cache is per-process and in-memory.** It resets on restart and
  is not shared between workers, so a cold process re-embeds a corpus once.
- **A gap map measures your search as much as it measures the field.** Widen the
  corpus and a void can close. Every result says so.
- **Funder policy on AI-assisted preparation varies and changes.** Drafts carry a
  verification checklist, but checking current NIH/NSF and institutional guidance
  is the author's job and the tool says so.

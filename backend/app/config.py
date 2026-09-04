"""Application settings and the monetization model.

Pricing principle: **charge for the thinking, not the reading.**

The previous model charged a flat 2 credits per paper ingested and a flat 10 to
map gaps. That inverted the incentives — it taxed exactly the behaviour that
makes the product good (large corpora) and it under-charged the one step whose
cost scales without bound (LLM synthesis over a big corpus). At 100 full-text
papers the old flat fee lost money on every call.

So:

  * Discovery and ingestion are near-free. Big corpora make better maps, make
    the account stickier, and cost us bandwidth rather than tokens.
  * Deterministic compute (gap geometry, power analysis) is cheap or free. It
    runs on CPU we already pay for, and giving it away builds the trust that
    the paid steps depend on. Power analysis is free forever — it is the most
    useful honest thing here and it costs us nothing.
  * LLM steps are metered on the tokens they actually consume, at a fixed
    markup. Margin is structural rather than a guess, and it holds whether the
    corpus is five papers or five hundred.
"""
from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore",
                                      populate_by_name=True)

    secret_key: str = "dev-secret-change-me"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    environment: str = "development"

    # --- Datastore ---
    # Airtable is the only persistence layer: users, credits, projects, papers
    # and artifacts all live in one base. `airtable_api_key` is a personal
    # access token; `airtable_workspace_id` is only needed if you want
    # setup_airtable.py to create the base for you rather than doing it by hand.
    airtable_api_key: str = ""
    airtable_base_id: str = ""
    airtable_workspace_id: str = ""

    # --- Reasoning ---
    # Sonnet 5 is the default: the model's job here is exposition over material
    # the geometry already established, not open-ended discovery, and that is a
    # task Sonnet does well at a fraction of the price. Because token cost is
    # passed straight through to the credit price, the model choice sets what
    # users pay rather than what we keep — so the cheaper default is a cheaper
    # product, not a thinner margin. Set ANTHROPIC_MODEL=claude-opus-5 for
    # harder synthesis; nothing else needs to change.
    llm_provider: str = "none"          # "none" | "anthropic" | "openai"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-sonnet-5"
    anthropic_effort: str = "high"      # low | medium | high | xhigh | max

    # OpenAI. `chatgpt_api_key` is accepted as an alias because that is the name
    # people reach for; `openai_api_key` below prefers whichever is populated.
    openai_api_key_raw: str = Field(default="", alias="OPENAI_API_KEY")
    chatgpt_api_key: str = ""
    openai_model: str = "gpt-5"
    openai_effort: str = "medium"       # minimal | low | medium | high

    # --- Embeddings (the gap map's input) ---
    embedding_provider: str = "tfidf"   # "tfidf" (offline, free) | "voyage"
    voyage_api_key: str = ""
    voyage_model: str = "voyage-3-large"

    # --- Discovery ---
    # All three are free, keyless public APIs. OpenAlex and Crossref ask for a
    # contact address in the User-Agent in exchange for the fast rate-limit pool.
    contact_email: str = ""
    enable_arxiv: bool = True
    enable_openalex: bool = True
    enable_pubmed: bool = True
    fulltext_enabled: bool = True
    fulltext_max_chars: int = 60_000

    access_token_expire_minutes: int = 60 * 24 * 7

    @property
    def openai_api_key(self) -> str:
        """Whichever OpenAI key is set. OPENAI_API_KEY wins if both are."""
        return (self.openai_api_key_raw or self.chatgpt_api_key).strip()

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def user_agent(self) -> str:
        contact = f"; mailto:{self.contact_email}" if self.contact_email else ""
        return f"Lacuna/1.0 (research gap mapping{contact})"

    @property
    def is_production(self) -> bool:
        return self.environment.lower() in ("production", "prod")


@lru_cache
def get_settings() -> Settings:
    return Settings()


# ---------------------------------------------------------------------------
# Metering
# ---------------------------------------------------------------------------

# What one credit is worth to us in list-price dollars.
USD_PER_CREDIT = 0.02

# Multiplier applied to raw API cost. 4x ⇒ a 75% gross margin on metered steps,
# which has to cover infrastructure, failed calls we don't bill for, and support.
MARGIN_MULTIPLE = 4.0

# One billing rate for every model, for now.
#
# Metered actions used to be priced from a per-model table, so the same action
# cost a different number of credits depending on which vendor answered. While
# the product is in testing that is churn for no benefit: it makes quotes
# unstable, it makes two users' invoices incomparable, and it means adding a
# provider is a pricing change. A single rate keeps the credit cost of an action
# a property of the action.
#
# The rate is the Claude Sonnet list price, which is at or above what the other
# supported models cost — so the configured margin is a floor rather than an
# estimate. Revisit this before launch: if a materially more expensive model
# (Opus, say) becomes the default, this rate would under-recover and would need
# to move with it.
BILLING_RATE_USD_PER_MTOK: dict[str, float] = {"input": 2.00, "output": 10.00}


# Embedding spend is a different matter: it only exists when dense embeddings
# are switched on, and it is a genuine per-token pass-through rather than a
# choice between vendors doing the same job. Verify against
# https://docs.voyageai.com/docs/pricing.
EMBEDDING_PRICING_USD_PER_MTOK: dict[str, float] = {
    "voyage-3-large": 0.18,
    "voyage-3.5": 0.06,
    "voyage-3.5-lite": 0.02,
}


def embedding_pricing(model: str) -> float:
    """USD per million tokens for an embedding model; 0.0 if unknown."""
    return EMBEDDING_PRICING_USD_PER_MTOK.get(model, 0.0)


def model_pricing(_model: str = "") -> dict[str, float]:
    """The billing rate. Takes a model name only so callers read naturally.

    Deliberately model-independent: see the note above. Because there is no
    lookup there is also no "unknown model" case, which removes the failure mode
    where a typo in a model id silently changed what users were charged.
    """
    return BILLING_RATE_USD_PER_MTOK


# ---------------------------------------------------------------------------
# Action catalogue
# ---------------------------------------------------------------------------
# `flat`     — credits charged regardless of size (covers CPU and bandwidth).
# `per_unit` — credits per unit (paper, etc.), may be fractional; rounded up
#              once at the end so ingesting 5 papers costs 1, not 5.
# `metered`  — true ⇒ token cost is added on top, computed after the call.
ACTIONS: dict[str, dict] = {
    "literature_search": {
        "label": "Search the literature",
        "flat": 1, "per_unit": 0.0, "metered": False,
        "blurb": "arXiv + OpenAlex + PubMed, deduplicated.",
    },
    "paper_ingest": {
        "label": "Ingest papers",
        "flat": 0, "per_unit": 0.2, "metered": False,
        "unit": "paper",
        "blurb": "Metadata, citations and venue. Deliberately near-free — a bigger corpus is a better map.",
    },
    "fulltext_fetch": {
        "label": "Fetch full text",
        "flat": 0, "per_unit": 0.5, "metered": False,
        "unit": "paper",
        "blurb": "Pulls the sections where authors state what they did not do.",
    },
    "gap_map": {
        "label": "Compute the gap map",
        # Metered because dense embeddings cost tokens. On the default lexical
        # provider the metered component is exactly zero, so the price is the
        # flat fee and nothing else — but the field has to be honest about the
        # case where a model *is* involved.
        "flat": 8, "per_unit": 0.05, "metered": True,
        "unit": "paper",
        "blurb": "Projection, density estimation and significance testing. Free of model cost unless dense embeddings are enabled.",
    },
    "gap_narrative": {
        "label": "Interpret the voids",
        "flat": 2, "per_unit": 0.0, "metered": True,
        "blurb": "Reads the papers bordering each computed void and explains what is missing.",
    },
    "hypothesis_gen": {
        "label": "Generate hypotheses",
        "flat": 2, "per_unit": 0.0, "metered": True,
    },
    "experiment_design": {
        "label": "Design an experiment",
        "flat": 2, "per_unit": 0.0, "metered": True,
    },
    "simulation_run": {
        "label": "Run a simulation",
        "flat": 2, "per_unit": 0.0, "metered": True,
        "blurb": "Projects the designed experiment forward under stated assumptions.",
    },
    "power_analysis": {
        "label": "Power & feasibility analysis",
        "flat": 0, "per_unit": 0.0, "metered": False,
        "free": True,
        "blurb": "Free, always. Exact power analysis is pure arithmetic; charging for it would be rent.",
    },
    "explain_findings": {
        "label": "Explain the findings",
        "flat": 2, "per_unit": 0.0, "metered": True,
    },
    "draft_output": {
        "label": "Draft a document",
        "flat": 4, "per_unit": 0.0, "metered": True,
    },
}

ACTION_LABELS: dict[str, str] = {k: v["label"] for k, v in ACTIONS.items()}


# ---------------------------------------------------------------------------
# Plans
# ---------------------------------------------------------------------------
# Credits roll over on paid plans. Metered pricing already makes people
# hesitate before clicking; an expiry clock on top of it turns hesitation into
# churn, and the marginal cost of honouring an old credit is the same as a new one.
PLANS: dict[str, dict] = {
    "free": {
        "name": "Explorer",
        "price_usd": 0,
        "monthly_credits": 200,
        "seats": 1,
        "rollover": False,
        "blurb": "Enough to map a real 40-paper corpus and run unlimited power analyses.",
        "features": [
            "Unlimited power & feasibility analysis",
            "Full gap-map computation",
            "arXiv · OpenAlex · PubMed",
        ],
    },
    "researcher": {
        "name": "Researcher",
        "price_usd": 39,
        "monthly_credits": 3_000,
        "seats": 1,
        "rollover": True,
        "blurb": "For someone pushing on one hard question with grant money behind it.",
        "features": [
            "Everything in Explorer",
            "Unused credits roll over",
            "Full-text ingestion",
            "Document drafting with provenance",
        ],
    },
    "lab": {
        "name": "Lab",
        "price_usd": 199,
        "monthly_credits": 20_000,
        "seats": 5,
        "rollover": True,
        "blurb": "A shared corpus and a shared allowance for a group working one programme.",
        "features": [
            "Everything in Researcher",
            "5 seats on a shared credit pool",
            "Shared projects across the lab",
            "Priority discovery rate limits",
        ],
    },
}

TOPUPS: list[dict] = [
    {"credits": 500, "price_usd": 12},
    {"credits": 1_500, "price_usd": 30},
    {"credits": 5_000, "price_usd": 85},
]

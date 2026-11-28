"""Application settings and the monetization model.

The billing model is credit ("token") based. Every research action costs a
number of credits; plans and top-ups grant credits. This keeps the pricing
transparent: "analyze 5 papers" has a predictable cost the UI can quote up front.
"""
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    secret_key: str = "dev-secret-change-me"
    database_url: str = "sqlite:///./research_partner.db"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    llm_provider: str = "stub"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-sonnet-4-6"

    search_provider: str = "stub"
    serpapi_key: str = ""

    # Open scholarly sources (all optional; empty = keyless/anonymous access).
    openalex_mailto: str = ""            # joins OpenAlex's "polite pool"
    crossref_mailto: str = ""            # joins Crossref's "polite pool"
    semantic_scholar_api_key: str = ""   # dedicated S2 rate limit
    core_api_key: str = ""               # CORE is disabled without a key

    access_token_expire_minutes: int = 60 * 24 * 7

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


# ---------------------------------------------------------------------------
# Monetization model
# ---------------------------------------------------------------------------

# Credit cost per action. One "credit" is the atomic unit the user is billed in.
# Tune these freely — the frontend reads them from /billing/pricing so the UI
# always shows the true cost.
ACTION_COSTS: dict[str, int] = {
    "web_search": 3,          # a scraped/aggregated search pass
    "paper_ingest": 2,        # fetch + parse one paper (per paper)
    "gap_analysis": 10,       # map the whitespace across a corpus
    "hypothesis_gen": 8,      # generate testable hypotheses
    "experiment_design": 12,  # design an experiment / protocol
    "simulation_run": 15,     # run a simulation
    "explain_findings": 5,    # plain-language synthesis
    "draft_output": 25,       # turn the project into a fundable document
}

# Human-readable labels for the UI.
ACTION_LABELS: dict[str, str] = {
    "web_search": "Search the literature",
    "paper_ingest": "Ingest a paper",
    "gap_analysis": "Map knowledge gaps",
    "hypothesis_gen": "Generate hypotheses",
    "experiment_design": "Design an experiment",
    "simulation_run": "Run a simulation",
    "explain_findings": "Explain findings",
    "draft_output": "Draft a document",
}

# Subscription plans grant a monthly credit allowance.
PLANS: dict[str, dict] = {
    "free": {
        "name": "Explorer",
        "price_usd": 0,
        "monthly_credits": 50,
        "blurb": "Kick the tires. Enough to map one small corpus.",
    },
    "researcher": {
        "name": "Researcher",
        "price_usd": 29,
        "monthly_credits": 1000,
        "blurb": "For an individual pushing on one hard question.",
    },
    "lab": {
        "name": "Lab",
        "price_usd": 99,
        "monthly_credits": 5000,
        "blurb": "Shared allowance for a team working a research program.",
    },
}

# One-time credit top-ups for people who don't want a subscription.
TOPUPS: list[dict] = [
    {"credits": 250, "price_usd": 9},
    {"credits": 750, "price_usd": 24},
    {"credits": 2000, "price_usd": 59},
]

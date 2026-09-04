from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import airtable
from .config import get_settings
from .providers.base import ProviderUnavailable
from .providers.llm import active_model, reasoning_available
from .routers import auth, billing, research

logging.basicConfig(level=logging.INFO)
log = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.is_production and settings.secret_key == "dev-secret-change-me":
        raise RuntimeError(
            "SECRET_KEY is still the development default. Every session token "
            "this process issues would be forgeable by anyone who has read the "
            "source. Set a long random SECRET_KEY before running in production."
        )
    if not airtable.is_configured():
        log.warning(
            "Airtable is not configured — set AIRTABLE_API_KEY and AIRTABLE_BASE_ID "
            "in backend/.env and run `python setup_airtable.py`."
        )
    yield
    await airtable.close_client()


app = FastAPI(
    title="Lacuna — computed research gap mapping",
    version="0.2.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ProviderUnavailable)
async def provider_unavailable(request: Request, exc: ProviderUnavailable):
    """A failed provider is a 503 and, crucially, an uncharged one.

    The charge happens after the work in every handler, so an exception
    reaching here means the user's balance was never touched. Saying so
    explicitly is worth the line — silent billing was the previous behaviour.
    """
    return JSONResponse(
        status_code=503,
        content={"detail": str(exc), "charged": 0},
    )


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "airtable": airtable.is_configured(),
        "reasoning": reasoning_available(),
        "provider": settings.llm_provider if reasoning_available() else None,
        "model": active_model(),
        "embeddings": settings.embedding_provider,
        "discovery": {
            "arxiv": settings.enable_arxiv,
            "openalex": settings.enable_openalex,
            "pubmed": settings.enable_pubmed,
        },
    }


app.include_router(auth.router)
app.include_router(billing.router)
app.include_router(research.router)

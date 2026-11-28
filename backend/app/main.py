from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .database import init_db
from .routers import auth, billing, research

settings = get_settings()

app = FastAPI(title="Lacuna — AI Research Partner", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def _startup():
    init_db()


@app.get("/health")
def health():
    return {"status": "ok", "llm": settings.llm_provider, "search": settings.search_provider}


app.include_router(auth.router)
app.include_router(billing.router)
app.include_router(research.router)

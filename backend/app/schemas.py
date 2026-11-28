from datetime import datetime
from pydantic import BaseModel, EmailStr, ConfigDict, field_validator


# --- Auth ---
class SignupIn(BaseModel):
    email: EmailStr
    password: str
    name: str = ""


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: EmailStr
    name: str
    plan: str
    credits: int


# --- Billing ---
class LedgerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    delta: int
    balance_after: int
    reason: str
    detail: str
    created_at: datetime


class TopupIn(BaseModel):
    credits: int  # must match a configured top-up bundle


class PlanIn(BaseModel):
    plan: str


# --- Projects ---
class ProjectIn(BaseModel):
    title: str
    question: str = ""


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    question: str
    created_at: datetime


# --- Research ---
class SearchIn(BaseModel):
    query: str
    limit: int = 12
    include_web: bool = False
    sources: list[str] | None = None  # source ids; null/empty = all enabled

    @field_validator("limit")
    @classmethod
    def _clamp_limit(cls, v: int) -> int:
        return max(1, min(int(v), 40))


class IngestIn(BaseModel):
    project_id: int
    papers: list[dict]  # PaperResult dicts chosen by the user


class GapIn(BaseModel):
    project_id: int


class HypothesisIn(BaseModel):
    project_id: int


class ExperimentIn(BaseModel):
    project_id: int
    hypothesis: str


class SimulateIn(BaseModel):
    project_id: int
    experiment: dict


class ExplainIn(BaseModel):
    project_id: int


class DraftIn(BaseModel):
    project_id: int
    format: str = "grant_aims"  # grant_aims | related_work | prereg

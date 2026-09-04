from __future__ import annotations

from pydantic import BaseModel, ConfigDict, EmailStr, Field


# --- Auth ---
class SignupIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)
    name: str = ""


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    email: EmailStr
    name: str = ""
    plan: str = "free"
    credits: int = 0
    org_id: str = ""
    org_role: str = ""


class LedgerOut(BaseModel):
    delta: int
    balance_after: int
    reason: str
    detail: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    usd_cost: float = 0.0
    model: str = ""
    created_at: str = ""


class TopupIn(BaseModel):
    credits: int


class PlanIn(BaseModel):
    plan: str


class OrgIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class OrgInviteIn(BaseModel):
    email: EmailStr


# --- Projects ---
class ProjectIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    question: str = ""


class ProjectOut(BaseModel):
    id: str
    title: str
    question: str = ""
    created_at: str = ""


# --- Research ---
class SearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=400)
    limit: int = Field(default=15, ge=1, le=50)


class IngestIn(BaseModel):
    project_id: str
    papers: list[dict]
    fetch_full_text: bool = True


class GapIn(BaseModel):
    project_id: str


class NarrateIn(BaseModel):
    project_id: str


class HypothesisIn(BaseModel):
    project_id: str
    void_id: str = ""


class ExperimentIn(BaseModel):
    project_id: str
    hypothesis: str = Field(min_length=8, max_length=2000)


class PowerIn(BaseModel):
    """Inputs to the feasibility analysis. Free to run, so no project required."""

    project_id: str = ""
    test: str = "two_sample_t"
    effect: float = Field(default=0.5, gt=-10, lt=10)
    power: float = Field(default=0.8, gt=0, lt=1)
    alpha: float = Field(default=0.05, gt=0, lt=1)
    two_sided: bool = True
    groups: int = Field(default=3, ge=2, le=20)
    comparisons: int = Field(default=1, ge=1, le=200)
    cost_per_unit: float | None = Field(default=None, ge=0)
    budget: float | None = Field(default=None, ge=0)
    attrition: float = Field(default=0.0, ge=0, lt=1)
    save: bool = False


class ExplainIn(BaseModel):
    project_id: str


class DraftIn(BaseModel):
    project_id: str
    format: str = "grant_aims"

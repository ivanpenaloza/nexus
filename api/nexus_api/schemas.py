"""What the API accepts and returns."""

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

KEY_PATTERN = r"^[a-z0-9]([-a-z0-9]*[a-z0-9])?$"
Role = Literal["viewer", "editor", "owner"]
Stage = Literal["development", "candidate", "production", "retired"]


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Credentials(BaseModel):
    user: str
    password: str


class SessionOut(BaseModel):
    user: str
    token: str
    expires_at: datetime


class WhoAmI(BaseModel):
    user: str


class ProjectIn(BaseModel):
    key: str = Field(pattern=KEY_PATTERN, max_length=63)
    name: str = Field(min_length=1, max_length=120)
    description: str = ""


class ProjectPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None


class ProjectOut(Out):
    key: str
    name: str
    description: str
    created_by: str
    created_at: datetime
    role: Role | None = None
    models: int = 0
    evaluations: int = 0
    is_sample: bool = False


class MemberIn(BaseModel):
    user: str
    role: Role


class MemberOut(BaseModel):
    user: str
    role: Role


class ModelIn(BaseModel):
    key: str = Field(pattern=KEY_PATTERN, max_length=63)
    name: str = Field(min_length=1, max_length=120)
    model_type: str
    description: str = ""


class VersionIn(BaseModel):
    notes: str = ""


class StageIn(BaseModel):
    stage: Stage


class VersionOut(Out):
    version: int
    stage: Stage
    notes: str
    created_by: str
    created_at: datetime


class ModelOut(Out):
    key: str
    name: str
    model_type: str
    description: str
    created_by: str
    created_at: datetime
    versions: list[VersionOut] = []


class ColumnOut(BaseModel):
    name: str
    kind: Literal["number", "text", "other"]
    distinct: int
    examples: list[str]


class UploadOut(Out):
    id: int
    filename: str
    size_bytes: int
    rows: int
    columns: list[ColumnOut]
    created_at: datetime


class CheckIn(BaseModel):
    kpi: str
    operator: Literal[">=", ">", "<=", "<"] = ">="
    threshold: float


class EvaluationIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    model: str
    version: int | None = None
    upload_id: int
    columns: dict[str, Any]
    options: dict[str, Any] = {}
    segments: list[str] = []
    checks: list[CheckIn] = []
    data_from: date | None = None
    data_to: date | None = None

    @model_validator(mode="after")
    def _dates_in_order(self):
        if self.data_from and self.data_to and self.data_from > self.data_to:
            raise ValueError("The first day of the records is after the last one.")
        return self


class HeadlineKpi(BaseModel):
    label: str
    value: float | None
    unit: str


class EvaluationOut(Out):
    id: int
    name: str
    status: Literal["queued", "running", "succeeded", "failed"]
    model: str
    model_name: str
    model_type: str
    version: int | None
    filename: str
    rows: int | None
    headline: list[HeadlineKpi]
    checks_passed: bool | None
    error: str | None
    created_by: str
    created_at: datetime
    finished_at: datetime | None


class EvaluationDetail(EvaluationOut):
    columns: dict[str, Any]
    options: dict[str, Any]
    segments: list[str]
    data_from: date | None
    data_to: date | None
    report: dict[str, Any] | None


class PlaceKpi(BaseModel):
    name: str
    label: str
    unit: str
    higher_is_better: bool
    description: str


class PlacesEvaluation(BaseModel):
    """One evaluation with its KPIs in each state."""

    id: int
    name: str
    version: int | None
    data_from: date | None
    data_to: date | None
    rows: int
    events: int | None
    average_score: float | None
    kpis: dict[str, float | None]
    checks: list[dict[str, Any]]
    regions: list[dict[str, Any]]


class PlacesOut(BaseModel):
    kpis: list[PlaceKpi]
    evaluations: list[PlacesEvaluation]


class ActivityOut(Out):
    id: int
    at: datetime
    user_name: str
    action: str
    target: str
    detail: dict[str, Any]

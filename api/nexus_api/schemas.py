"""What the API accepts and returns."""

from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

KEY_PATTERN = r"^[a-z0-9]([-a-z0-9]*[a-z0-9])?$"
Role = Literal["viewer", "editor", "owner"]
Stage = Literal["development", "candidate", "production", "retired"]


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Credentials(BaseModel):
    email: str
    password: str


class ConfirmIn(Credentials):
    code: str = Field(max_length=20)


class CodeSent(BaseModel):
    code_sent: Literal[True] = True


class SessionOut(BaseModel):
    email: str
    token: str
    expires_at: datetime


class WhoAmI(BaseModel):
    email: str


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
    email: str
    role: Role


class MemberOut(BaseModel):
    email: str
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


class TrainingRunIn(BaseModel):
    run: str | None = Field(max_length=64)  # empty takes the link away


class VersionOut(Out):
    version: int
    stage: Stage
    notes: str
    training_run: str | None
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
    average_outcome: float | None  # not in reports made before the street maps
    kpis: dict[str, float | None]
    checks: list[dict[str, Any]]
    has_positions: bool
    regions: list[dict[str, Any]]


class PlacesOut(BaseModel):
    kpis: list[PlaceKpi]
    evaluations: list[PlacesEvaluation]


# The kinds of map that a project can add. Each has its own component in the portal.
ToolKind = Literal["country_map", "street_map", "area_map", "column_map"]
StateCode = Annotated[str, Field(pattern=r"^(0[1-9]|[12][0-9]|3[0-2])$")]
Position = tuple[
    Annotated[float, Field(ge=-180, le=180)],  # longitude
    Annotated[float, Field(ge=-85, le=85)],
]


class Shape(BaseModel):
    """Either some states together or a polygon drawn on the map."""

    states: list[StateCode] | None = Field(default=None, min_length=1, max_length=32)
    polygon: list[Position] | None = Field(default=None, min_length=3, max_length=400)

    @model_validator(mode="after")
    def _one_of_them(self):
        if (self.states is None) == (self.polygon is None):
            raise ValueError("An area is either a list of states or a polygon.")
        return self


class Area(Shape):
    id: str = Field(pattern=r"^[a-z0-9-]{1,40}$")
    name: str = Field(min_length=1, max_length=60)


class MapSettings(BaseModel):
    """The same for every kind of map, so that changing the kind loses nothing."""

    model_config = ConfigDict(extra="forbid")

    state: StateCode | None = None  # where the map opens; the whole country when empty
    areas: list[Area] = Field(default=[], max_length=20)

    @model_validator(mode="after")
    def _areas_apart(self):
        if len({area.id for area in self.areas}) < len(self.areas):
            raise ValueError("Two areas have the same identifier.")
        return self


class ToolIn(BaseModel):
    kind: ToolKind
    name: str = Field(min_length=1, max_length=80)
    settings: MapSettings = MapSettings()


class ToolPatch(BaseModel):
    kind: ToolKind | None = None
    name: str | None = Field(default=None, min_length=1, max_length=80)
    settings: MapSettings | None = None


class ToolOut(Out):
    id: int
    kind: ToolKind
    name: str
    settings: MapSettings
    created_by: str
    created_at: datetime


class PlaceNumbers(BaseModel):
    """What is known of the records of one place."""

    rows: int
    events: int | None
    few: bool
    average_score: float | None
    average_outcome: float | None
    kpis: dict[str, float | None]


class Municipality(PlaceNumbers):
    code: str


class SavedArea(BaseModel):
    id: str
    numbers: PlaceNumbers | None


class Hexagon(BaseModel):
    lng: float
    lat: float
    municipality: str | None  # the one at its centre
    rows: int
    average_score: float | None
    average_outcome: float | None


class HexagonsOut(BaseModel):
    metres: int  # from the centre of a hexagon to a corner, on the flat map
    hexagons: list[Hexagon]


class RecordOnMap(BaseModel):
    lng: float
    lat: float
    id: str
    prediction: float | str
    outcome: float | str
    details: dict[str, str]


class RecordsOut(BaseModel):
    total: int
    records: list[RecordOnMap]


class RunOut(BaseModel):
    """One training run: how it was set up and how good it was."""

    id: str
    name: str
    version: int | None
    started_at: datetime | None
    settings: dict[str, float | str]
    results: dict[str, dict[str, float]]  # file it was measured on -> KPI -> value


class RunsOut(BaseModel):
    connected: bool  # whether this installation has a tool that records training
    kpis: list[PlaceKpi]
    runs: list[RunOut]


class CurveOut(Out):
    name: str
    steps: list[int]
    values: list[float]


class HistoryEvaluation(BaseModel):
    id: int
    name: str
    version: int | None
    data_from: date | None
    data_to: date | None
    kpis: dict[str, float | None]
    checks: list[dict[str, Any]]


class HistoryOut(BaseModel):
    kpis: list[PlaceKpi]
    evaluations: list[HistoryEvaluation]


class MarginsOut(BaseModel):
    same_records: bool
    rounds: int
    confidence: int
    ranges: dict[str, tuple[float, float]]


# The charts of the Compare page. Each is in portal/src/compare/chart-kinds.tsx.
ComparisonChart = Literal[
    "kpis",
    "curves",
    "luck",
    "settings",
    "learning",
    "recipe",
    "history",
    "parallel",
    "scatter",
    "confusion",
    "table",
]


class ComparisonSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    evaluations: list[int] = Field(min_length=2, max_length=8)
    baseline: int
    hidden: list[int] = []
    charts: list[ComparisonChart] = Field(max_length=20)

    @model_validator(mode="after")
    def _makes_sense(self):
        chosen = set(self.evaluations)
        if len(chosen) < len(self.evaluations) or len(set(self.charts)) < len(self.charts):
            raise ValueError("Something is in the comparison twice.")
        if self.baseline not in chosen or not set(self.hidden) < chosen:
            raise ValueError("The baseline and what is hidden must be part of the comparison.")
        return self


class ComparisonIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    settings: ComparisonSettings


class ComparisonPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    settings: ComparisonSettings | None = None


class ComparisonOut(Out):
    id: int
    name: str
    settings: ComparisonSettings
    created_by: str
    created_at: datetime


ShareKind = Literal["project", "model", "evaluation", "comparison", "map"]


class ShareIn(BaseModel):
    """What to share. ``id`` is of the evaluation, comparison or map; ``model`` is a key.

    ``email`` lets that person open it, and ``is_open`` says whether anyone with the link can.
    """

    kind: ShareKind
    id: int | None = Field(None, ge=1, lt=2**31)
    model: str | None = None
    view: dict[
        Literal["month", "kpi", "version", "state"], Annotated[str, Field(max_length=60)]
    ] = {}
    email: str | None = None
    is_open: bool | None = None


class SharePatch(BaseModel):
    is_open: bool | None = None
    is_updated: Literal[True] | None = None  # share a comparison as it is now


class SharePersonIn(BaseModel):
    email: str


class SharePersonOut(Out):
    email: str
    added_at: datetime
    sent_at: datetime | None
    opened_at: datetime | None


class ShareOut(BaseModel):
    """For the owners of the project."""

    number: int
    key: str
    kind: ShareKind
    id: int | None
    model: str | None
    name: str
    about: str
    is_open: bool
    is_behind: bool  # the comparison was changed after it was shared
    created_by: str
    created_at: datetime
    people: list[SharePersonOut]


class SharesOut(BaseModel):
    open_links: bool  # whether this installation allows them
    shares: list[ShareOut]


class ReceivedShare(BaseModel):
    """In the list "Shared with me"."""

    key: str
    kind: ShareKind
    name: str
    about: str
    shared_by: str
    shared_at: datetime
    is_new: bool


class SharedOut(BaseModel):
    """What the page of a share starts with."""

    kind: ShareKind
    id: int | None
    model: str | None
    view: dict[str, str]
    name: str
    shared_by: str
    email: str | None  # of the person who opened it, if they logged in


class ActivityOut(Out):
    id: int
    at: datetime
    user_name: str
    action: str
    target: str
    detail: dict[str, Any]

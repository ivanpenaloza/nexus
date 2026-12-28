"""Database tables."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from nexus_api.clock import now
from nexus_api.db import Base

# Who did something: an email, or "Schedule".
EMAIL = String(254)


class Installation(Base):
    """One row that says what this database is for. See ``nexus_api.installation``."""

    __tablename__ = "installation"
    __table_args__ = (
        CheckConstraint("id = 1", name="installation_one_row"),
        CheckConstraint(
            "environment IN ('local', 'dev', 'production')", name="installation_environment"
        ),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    environment: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(primary_key=True)
    # What the person logs in with, in lower case. See ``nexus_api.emails``.
    email: Mapped[str] = mapped_column(EMAIL, unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    # Invented data. No route sets this, and the database refuses it in production.
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # Where the person left the assistant's symbol, as shares of the room it has: 0 is the left or
    # top edge, 1 the right or bottom. It is kept here so that it is in the same place after
    # signing in anywhere.
    symbol_x: Mapped[float | None] = mapped_column(Float)
    symbol_y: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AccountSession(Base):
    __tablename__ = "account_sessions"

    # SHA-256 of the token: a copy of this table does not let anyone sign in.
    token_digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    account: Mapped[Account] = relationship()


class EmailCode(Base):
    """A code sent to an email that has no account yet. See ``nexus_api.sign_up``."""

    __tablename__ = "email_codes"

    email: Mapped[str] = mapped_column(EMAIL, primary_key=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    code_hash: Mapped[str] = mapped_column(String(255))
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    tries: Mapped[int] = mapped_column(SmallInteger, default=0)


class ExpectedPerson(Base):
    """An email that whoever looks after Nexus answers for. See ``nexus_api.let_in``."""

    __tablename__ = "expected_people"

    email: Mapped[str] = mapped_column(EMAIL, primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(63), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    # Invented data. No route sets this, and the database refuses it in production.
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    members: Mapped[list[ProjectMember]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )


class ProjectMember(Base):
    __tablename__ = "project_members"

    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    account_id: Mapped[int] = mapped_column(
        ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True
    )
    role: Mapped[str] = mapped_column(String(16))  # owner, editor or viewer

    project: Mapped[Project] = relationship(back_populates="members")
    account: Mapped[Account] = relationship()


class Model(Base):
    __tablename__ = "models"
    __table_args__ = (UniqueConstraint("project_id", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(63))
    name: Mapped[str] = mapped_column(String(120))
    model_type: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    versions: Mapped[list[ModelVersion]] = relationship(
        back_populates="model", cascade="all, delete-orphan", order_by="ModelVersion.version"
    )


class ModelVersion(Base):
    __tablename__ = "model_versions"
    __table_args__ = (
        UniqueConstraint("model_id", "version"),
        UniqueConstraint("model_id", "training_run", name="one_version_per_training_run"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    model_id: Mapped[int] = mapped_column(ForeignKey("models.id", ondelete="CASCADE"))
    version: Mapped[int] = mapped_column(Integer)
    stage: Mapped[str] = mapped_column(String(16), default="development")
    notes: Mapped[str] = mapped_column(Text, default="")
    # The run that trained it, as the tracking tool calls it. See ``nexus_api.training``.
    training_run: Mapped[str | None] = mapped_column(String(64))
    # The stage MLflow was last told about; another value than ``stage`` is still to be sent.
    mlflow_stage: Mapped[str | None] = mapped_column(String(16))
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    model: Mapped[Model] = relationship(back_populates="versions")


class Upload(Base):
    __tablename__ = "uploads"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    filename: Mapped[str] = mapped_column(String(255))
    stored_as: Mapped[str] = mapped_column(String(255))
    size_bytes: Mapped[int] = mapped_column(Integer)
    rows: Mapped[int] = mapped_column(Integer)
    columns: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Evaluation(Base):
    __tablename__ = "evaluations"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    model_id: Mapped[int] = mapped_column(ForeignKey("models.id", ondelete="CASCADE"))
    model_version_id: Mapped[int | None] = mapped_column(
        ForeignKey("model_versions.id", ondelete="SET NULL")
    )
    upload_id: Mapped[int] = mapped_column(ForeignKey("uploads.id"))
    name: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(16), default="queued")
    columns: Mapped[dict[str, Any]] = mapped_column(JSON)
    options: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    segments: Mapped[list[str]] = mapped_column(JSON, default=list)
    checks: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    # The days the records belong to, so that evaluations can be put in order of time.
    data_from: Mapped[date | None] = mapped_column(Date)
    data_to: Mapped[date | None] = mapped_column(Date)
    report: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    error: Mapped[str | None] = mapped_column(Text)
    # Where MLflow keeps a copy of the KPIs; empty until they are sent.
    mlflow_run_id: Mapped[str | None] = mapped_column(String(64))
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    model: Mapped[Model] = relationship()
    model_version: Mapped[ModelVersion | None] = relationship()
    upload: Mapped[Upload] = relationship()


class ProjectTool(Base):
    """A map, or another view, that the members of a project added to it."""

    __tablename__ = "project_tools"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(80))
    settings: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class SavedComparison(Base):
    """Evaluations that someone put side by side, with the charts they chose."""

    __tablename__ = "saved_comparisons"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    settings: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Share(Base):
    """One thing that an owner lets other people see, and nothing else of the project.

    What it reaches is decided in ``nexus_api.sharing``, and nowhere else.
    """

    __tablename__ = "shares"
    __table_args__ = (UniqueConstraint("project_id", "what", name="one_share_per_thing"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # The secret part of its address. Whoever has it can open the share while the link is open.
    key: Mapped[str] = mapped_column(String(64), unique=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))  # project, model, evaluation, comparison or map
    what: Mapped[str] = mapped_column(String(60))  # the same thing is shared only once
    model_id: Mapped[int | None] = mapped_column(ForeignKey("models.id", ondelete="CASCADE"))
    evaluation_id: Mapped[int | None] = mapped_column(
        ForeignKey("evaluations.id", ondelete="CASCADE")
    )
    comparison_id: Mapped[int | None] = mapped_column(
        ForeignKey("saved_comparisons.id", ondelete="CASCADE")
    )
    tool_id: Mapped[int | None] = mapped_column(ForeignKey("project_tools.id", ondelete="CASCADE"))
    # A comparison as it was when it was shared: adding an evaluation to it later shows nothing new.
    name: Mapped[str | None] = mapped_column(String(80))
    settings: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    # What a map showed when it was shared: its month, KPI, version and state.
    view: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    # Whether anyone who has the link can open it, also without an account.
    is_open: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    project: Mapped[Project] = relationship()
    people: Mapped[list[SharePerson]] = relationship(
        cascade="all, delete-orphan", order_by="SharePerson.added_at"
    )


class SharePerson(Base):
    """Someone who can open a share. They can have no account yet."""

    __tablename__ = "share_people"

    share_id: Mapped[int] = mapped_column(
        ForeignKey("shares.id", ondelete="CASCADE"), primary_key=True
    )
    email: Mapped[str] = mapped_column(EMAIL, primary_key=True, index=True)
    added_by: Mapped[str] = mapped_column(EMAIL)  # the owner who shared it with them
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # the message
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # the first time


class Pipeline(Base):
    """Blocks that run in order, by hand or at a time. Airflow runs them; it calls them a Dag."""

    __tablename__ = "pipelines"
    __table_args__ = (UniqueConstraint("project_id", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    model_id: Mapped[int | None] = mapped_column(ForeignKey("models.id", ondelete="SET NULL"))
    key: Mapped[str] = mapped_column(String(63))
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    # What people asked for: on, pausing (when the run that is going ends) or paused.
    # Airflow is made to match it, so it can be asked for while Airflow is down.
    wanted: Mapped[str] = mapped_column(String(16), default="on")
    paused_by: Mapped[str | None] = mapped_column(EMAIL)
    paused_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    on_since: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    project: Mapped[Project] = relationship()
    model: Mapped[Model | None] = relationship()
    versions: Mapped[list[PipelineVersion]] = relationship(
        back_populates="pipeline",
        cascade="all, delete-orphan",
        order_by="PipelineVersion.number",
    )

    @property
    def current(self) -> PipelineVersion:
        return self.versions[-1]


class PipelineVersion(Base):
    """What Airflow runs. It never changes: another time or setting makes another version."""

    __tablename__ = "pipeline_versions"
    __table_args__ = (UniqueConstraint("pipeline_id", "number"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    pipeline_id: Mapped[int] = mapped_column(ForeignKey("pipelines.id", ondelete="CASCADE"))
    number: Mapped[int] = mapped_column(Integer)
    definition: Mapped[dict[str, Any]] = mapped_column(JSON)
    # Version of the model -> the training run that has its file, fixed when published.
    models: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    mode: Mapped[str] = mapped_column(String(16), default="manual")  # manual, trial, production
    model_version: Mapped[int | None] = mapped_column(Integer)
    schedule: Mapped[str | None] = mapped_column(String(60))
    timezone: Mapped[str] = mapped_column(String(40))
    finish_by: Mapped[str | None] = mapped_column(String(5))
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    # Airflow only looks at times after this one, so publishing starts nothing by itself.
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    retired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # What Airflow says about it: waiting (not read yet), ready or error.
    ready: Mapped[str] = mapped_column(String(16), default="waiting")
    ready_problem: Mapped[str | None] = mapped_column(Text)
    in_engine: Mapped[str | None] = mapped_column(String(16))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    pipeline: Mapped[Pipeline] = relationship(back_populates="versions")

    @property
    def engine_id(self) -> str:
        return f"nexus-d{self.id:06d}"


class PastJob(Base):
    """Past days that someone asked to run together, one after another."""

    __tablename__ = "past_jobs"

    id: Mapped[int] = mapped_column(primary_key=True)
    pipeline_id: Mapped[int] = mapped_column(
        ForeignKey("pipelines.id", ondelete="CASCADE"), index=True
    )
    first: Mapped[date] = mapped_column(Date)
    last: Mapped[date] = mapped_column(Date)
    which: Mapped[str] = mapped_column(String(16))
    days: Mapped[int] = mapped_column(Integer)  # how many runs were asked for
    state: Mapped[str] = mapped_column(String(16), default="running")
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    pipeline: Mapped[Pipeline] = relationship()


class PipelineRun(Base):
    """One run of a pipeline, kept here so its history is there when Airflow is not."""

    __tablename__ = "pipeline_runs"
    __table_args__ = (
        UniqueConstraint("pipeline_id", "number"),
        UniqueConstraint("engine_id", "engine_run_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    pipeline_id: Mapped[int] = mapped_column(ForeignKey("pipelines.id", ondelete="CASCADE"))
    version_id: Mapped[int] = mapped_column(ForeignKey("pipeline_versions.id", ondelete="CASCADE"))
    past_job_id: Mapped[int | None] = mapped_column(ForeignKey("past_jobs.id", ondelete="CASCADE"))
    number: Mapped[int] = mapped_column(Integer)
    engine_id: Mapped[str] = mapped_column(String(40))
    engine_run_id: Mapped[str | None] = mapped_column(String(250))
    # schedule, manual, past, sample, or data: Nexus started it because a table changed.
    trigger: Mapped[str] = mapped_column(String(16))
    # The run that left the data this one began with.
    started_by_run_id: Mapped[int | None] = mapped_column(
        ForeignKey("pipeline_runs.id", ondelete="SET NULL")
    )
    as_of: Mapped[date] = mapped_column(Date)
    expected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    state: Mapped[str] = mapped_column(String(16), default="requested", index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    requested_by: Mapped[str | None] = mapped_column(EMAIL)
    stopped_by: Mapped[str | None] = mapped_column(EMAIL)
    note: Mapped[str] = mapped_column(Text, default="")
    # Settings for this run only: block -> setting -> value.
    settings: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    # What people and the schedule did to it: at, user, text.
    actions: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    # Whether its models and evaluations are already in Nexus.
    is_collected: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    evaluation_id: Mapped[int | None] = mapped_column(
        ForeignKey("evaluations.id", ondelete="SET NULL")
    )

    pipeline: Mapped[Pipeline] = relationship()
    version: Mapped[PipelineVersion] = relationship()
    past_job: Mapped[PastJob | None] = relationship()
    started_by_run: Mapped[PipelineRun | None] = relationship(remote_side=[id])
    blocks: Mapped[list[BlockRun]] = relationship(
        back_populates="run", cascade="all, delete-orphan", order_by="BlockRun.attempt"
    )


class BlockRun(Base):
    """One try of one block in one run."""

    __tablename__ = "block_runs"
    __table_args__ = (UniqueConstraint("run_id", "block", "attempt"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("pipeline_runs.id", ondelete="CASCADE"))
    block: Mapped[str] = mapped_column(String(40))
    attempt: Mapped[int] = mapped_column(Integer)
    state: Mapped[str] = mapped_column(String(16))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    retry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # What the block wrote about itself; see ``nexus_blocks.step``.
    result: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    message: Mapped[str | None] = mapped_column(Text)

    run: Mapped[PipelineRun] = relationship(back_populates="blocks")


class Dataset(Base):
    """A table of a project in the medallion, or the training set of a model.

    ``table`` is uploaded: it is in bronze as it arrived, and in silver clean. ``shared`` is made
    from others and is in gold. ``training`` is what a model learns from, and is not medallion.
    """

    __tablename__ = "datasets"
    __table_args__ = (UniqueConstraint("project_id", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    # The pipeline that writes it. All the uploaded tables of a project have the same one.
    pipeline_id: Mapped[int | None] = mapped_column(ForeignKey("pipelines.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(16))  # table, shared or training
    key: Mapped[str] = mapped_column(String(63))
    # Its folder. A training set has the one of its model.
    folder: Mapped[str] = mapped_column(String(63))
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    # What a good row is. Only for ``table``; see ``nexus_blocks.rules``.
    rules: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    project: Mapped[Project] = relationship()
    pipeline: Mapped[Pipeline | None] = relationship()
    versions: Mapped[list[DatasetVersion]] = relationship(
        back_populates="dataset",
        cascade="all, delete-orphan",
        order_by="DatasetVersion.number",
    )


class DatasetVersion(Base):
    """One version in one level. The files and their manifest are in the storage; see ``lake``."""

    __tablename__ = "dataset_versions"
    __table_args__ = (UniqueConstraint("dataset_id", "layer", "number"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_id: Mapped[int] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"))
    layer: Mapped[str] = mapped_column(String(16))  # bronze, silver, gold or training
    number: Mapped[int] = mapped_column(Integer)
    address: Mapped[str] = mapped_column(String(400))
    fingerprint: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    rows: Mapped[int] = mapped_column(BigInteger)
    columns: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    # The versions it was made from: table, layer, version and address.
    sources: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    # The rules of its table when it arrived, for bronze.
    rules: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    # What else is known: the name of the file, its bad rows, the parts of a training set.
    detail: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    # The run that made it. For bronze, the one that cleans it.
    run_id: Mapped[int | None] = mapped_column(ForeignKey("pipeline_runs.id", ondelete="SET NULL"))
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    dataset: Mapped[Dataset] = relationship(back_populates="versions")
    run: Mapped[PipelineRun | None] = relationship()


class WaitingTrainingSet(Base):
    """A training set to prepare as soon as its table of gold is ready again."""

    __tablename__ = "waiting_training_sets"

    dataset_id: Mapped[int] = mapped_column(  # the table of gold
        ForeignKey("datasets.id", ondelete="CASCADE"), primary_key=True
    )
    model_id: Mapped[int] = mapped_column(ForeignKey("models.id", ondelete="CASCADE"))
    settings: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Workspace(Base):
    """The files of a model, that people write in the editor."""

    __tablename__ = "workspaces"

    id: Mapped[int] = mapped_column(primary_key=True)
    model_id: Mapped[int] = mapped_column(ForeignKey("models.id", ondelete="CASCADE"), unique=True)
    folders: Mapped[list[str]] = mapped_column(JSON, default=list)  # also the empty ones
    # Every change of a file takes the next number, so an old copy of it is always recognised.
    changes: Mapped[int] = mapped_column(Integer, default=0)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    files: Mapped[list[WorkspaceFile]] = relationship(
        cascade="all, delete-orphan", order_by="WorkspaceFile.path"
    )


class WorkspaceFile(Base):
    __tablename__ = "workspace_files"
    __table_args__ = (UniqueConstraint("workspace_id", "path"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    workspace_id: Mapped[int] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    path: Mapped[str] = mapped_column(String(160))
    text: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer)
    changed_by: Mapped[str] = mapped_column(EMAIL)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class WorkspaceCopy(Base):
    """The files as they were before a change that took something away."""

    __tablename__ = "workspace_copies"

    id: Mapped[int] = mapped_column(primary_key=True)
    workspace_id: Mapped[int] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    code: Mapped[str] = mapped_column(String(32), unique=True)
    folders: Mapped[list[str]] = mapped_column(JSON)
    files: Mapped[dict[str, str]] = mapped_column(JSON)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class EditorKey(Base):
    """What VS Code shows to Nexus: it opens one model, while the session of the person lasts."""

    __tablename__ = "editor_keys"

    digest: Mapped[str] = mapped_column(String(64), primary_key=True)  # SHA-256, as in a session
    session_digest: Mapped[str] = mapped_column(
        ForeignKey("account_sessions.token_digest", ondelete="CASCADE"), index=True
    )
    model_id: Mapped[int] = mapped_column(ForeignKey("models.id", ondelete="CASCADE"), index=True)


class Training(Base):
    """One time that the files of a model were trained with, exactly as they were."""

    __tablename__ = "trainings"
    __table_args__ = (UniqueConstraint("model_id", "number"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    model_id: Mapped[int] = mapped_column(ForeignKey("models.id", ondelete="CASCADE"))
    number: Mapped[int] = mapped_column(Integer)  # "Run 46"
    # Its name outside the database: its jobs, its folder and its mark in MLflow.
    code: Mapped[str] = mapped_column(String(32), unique=True)
    # waiting, checking, training, finished, failed or stopped
    state: Mapped[str] = mapped_column(String(16), default="waiting", index=True)
    # What nexus.yaml said; see ``nexus_api.making.recipe``.
    recipe: Mapped[dict[str, Any]] = mapped_column(JSON)
    files: Mapped[dict[str, str]] = mapped_column(JSON)
    folders: Mapped[list[str]] = mapped_column(JSON)
    # The archive of the files in the storage, and what it is recognised by.
    archive: Mapped[str] = mapped_column(String(400))
    training_set_id: Mapped[int | None] = mapped_column(
        ForeignKey("dataset_versions.id", ondelete="SET NULL")
    )
    # What it learned from, kept also when the table is gone; see ``training_sets.used``.
    learned_from: Mapped[dict[str, Any]] = mapped_column(JSON)
    checks: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    points: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    results: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    log: Mapped[str] = mapped_column(Text, default="")
    problem: Mapped[str | None] = mapped_column(Text)
    model_file: Mapped[str | None] = mapped_column(String(400))
    # It runs in the machine of the long trainings, also while the server is off.
    is_long: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # When it last saved its progress, and how many times it went on from there because the place
    # where it ran stopped.
    saved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resumed: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Its run in MLflow; empty until it is sent.
    run_id: Mapped[str | None] = mapped_column(String(64))
    version_id: Mapped[int | None] = mapped_column(
        ForeignKey("model_versions.id", ondelete="SET NULL")
    )
    # Whether MLflow already has its version.
    is_registered: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # Making a version from it; see ``nexus_api.making.versions``.
    making: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    model: Mapped[Model] = relationship()
    version: Mapped[ModelVersion | None] = relationship()
    training_set: Mapped[DatasetVersion | None] = relationship()


class Scoring(Base):
    """Every customer of a day of the features, scored with a version made in the editor."""

    __tablename__ = "scorings"

    id: Mapped[int] = mapped_column(primary_key=True)
    version_id: Mapped[int] = mapped_column(
        ForeignKey("model_versions.id", ondelete="CASCADE"), index=True
    )
    code: Mapped[str] = mapped_column(String(32), unique=True)
    state: Mapped[str] = mapped_column(String(16), default="waiting", index=True)
    # The version of the table of gold that it reads.
    features_id: Mapped[int | None] = mapped_column(
        ForeignKey("dataset_versions.id", ondelete="SET NULL")
    )
    day: Mapped[date | None] = mapped_column(Date)
    rows: Mapped[int | None] = mapped_column(BigInteger)
    average: Mapped[float | None] = mapped_column(Float)
    # How many times the place where the code runs stopped while it was there.
    tries: Mapped[int] = mapped_column(Integer, default=0)
    address: Mapped[str | None] = mapped_column(String(400))
    problem: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    version: Mapped[ModelVersion] = relationship()
    features: Mapped[DatasetVersion | None] = relationship()


class ProductionRequest(Base):
    """Someone asks an owner to put a version in production."""

    __tablename__ = "production_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    version_id: Mapped[int] = mapped_column(
        ForeignKey("model_versions.id", ondelete="CASCADE"), index=True
    )
    asked_by: Mapped[str] = mapped_column(EMAIL)
    owner: Mapped[str] = mapped_column(EMAIL)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class EnginePart(Base):
    """A part of the engine and when it last answered: scheduler, reader, api or mlflow."""

    __tablename__ = "engine_parts"

    name: Mapped[str] = mapped_column(String(16), primary_key=True)
    state: Mapped[str] = mapped_column(String(16))  # ok or down
    last_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    history: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    detail: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class Chat(Base):
    """A conversation of one person with the assistant. Nobody else can read it."""

    __tablename__ = "chats"

    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(
        ForeignKey("accounts.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    # Set while an answer is being written, so that one chat never has two at once.
    answering_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    messages: Mapped[list[ChatMessage]] = relationship(
        back_populates="chat", cascade="all, delete-orphan", order_by="ChatMessage.id"
    )


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id: Mapped[int] = mapped_column(primary_key=True)
    chat_id: Mapped[int] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), index=True)
    who: Mapped[str] = mapped_column(String(16))  # person or assistant
    text: Mapped[str] = mapped_column(Text, default="")
    state: Mapped[str] = mapped_column(String(16), default="done")  # done, stopped or failed
    # What was shown with the text: rankings, comparisons, links and proposals.
    cards: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    # What each agent did, to draw the diagram again.
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    chat: Mapped[Chat] = relationship(back_populates="messages")


class ChatProposal(Base):
    """A change that the assistant wrote down. Nothing happens until the person confirms it."""

    __tablename__ = "chat_proposals"

    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(
        ForeignKey("accounts.id", ondelete="CASCADE"), index=True
    )
    # It outlives its chat, so deleting chats does not reset the limit of changes.
    chat_id: Mapped[int | None] = mapped_column(ForeignKey("chats.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(40))
    settings: Mapped[dict[str, Any]] = mapped_column(JSON)
    # What the person read before confirming. If it is no longer true, it is not done.
    title: Mapped[str] = mapped_column(String(200))
    lines: Mapped[list[str]] = mapped_column(JSON)
    button: Mapped[str] = mapped_column(String(40))
    # open, confirmed, cancelled or failed. An open one also ends with time.
    state: Mapped[str] = mapped_column(String(16), default="open")
    result: Mapped[str] = mapped_column(Text, default="")
    address: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AssistantDay(Base):
    """What one person used of the assistant in one day. Only counts, never what was said."""

    __tablename__ = "assistant_days"

    account_id: Mapped[int] = mapped_column(
        ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True
    )
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    questions: Mapped[int] = mapped_column(Integer, default=0)
    # Tokens, which is how the model is paid.
    tokens_new: Mapped[int] = mapped_column(Integer, default=0)
    tokens_kept: Mapped[int] = mapped_column(Integer, default=0)
    tokens_reused: Mapped[int] = mapped_column(Integer, default=0)
    tokens_written: Mapped[int] = mapped_column(Integer, default=0)
    speech_seconds: Mapped[int] = mapped_column(Integer, default=0)


class SeedProject(Base):
    """What the seed created, so it can tell its own work from people's (see seed/)."""

    __tablename__ = "seed_projects"

    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    as_of: Mapped[date] = mapped_column(Date)
    # The last line of the activity log written by the seed; empty while it is working.
    last_audit_id: Mapped[int | None] = mapped_column(Integer)


class AuditRecord(Base):
    """One line per change anyone makes. Rows are only ever added."""

    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)
    user_name: Mapped[str] = mapped_column(EMAIL)
    action: Mapped[str] = mapped_column(String(60))
    project_id: Mapped[int | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), index=True
    )
    target: Mapped[str] = mapped_column(EMAIL, default="")
    detail: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)

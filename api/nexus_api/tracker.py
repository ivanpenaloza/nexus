"""Keeps the record of models outside Nexus up to date, and Nexus with it.

``Tracker`` is the port: what Nexus asks of a tool that keeps evaluations and versions, in the
words of Nexus. MLflow is its adapter. ``TrackerLink`` decides what is sent and what is brought:
sent, the KPIs of each evaluation (never records), the trainings of the editor with their models,
and the stage of each version; brought, the versions that people registered in the tool directly.
What could not be sent while the tool was away is still marked as unsent, so the next turn sends it.
"""

from __future__ import annotations

import logging
import math
import time
from dataclasses import dataclass
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Protocol

from nexus_blocks import files
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from nexus_api.clock import aware
from nexus_api.config import get_settings
from nexus_api.models import (
    Evaluation,
    Model,
    ModelVersion,
    Pipeline,
    PipelineRun,
    Project,
    Training,
)
from nexus_api.pipelines import parts
from nexus_api.pipelines.collect import adopt_version
from nexus_api.pipelines.sync import MOVING

log = logging.getLogger(__name__)

MOST_AT_ONCE = 5
CLEAN = ".ubj"  # the only model files that leave Nexus; see ``FinishedTraining.file``
SECONDS, ADOPT_SECONDS = 10, 60


class TrackerDown(Exception):
    """The tool did not answer; the next turn asks again."""


class TrackerRefused(Exception):
    """The tool does not accept something, and asking again would not change that."""


@dataclass(frozen=True)
class MeasuredVersion:
    """An evaluation, as it leaves Nexus."""

    id: int
    project: str
    model: str
    name: str
    version: int | None
    file: str
    created_by: str
    created_at: datetime
    finished_at: datetime
    kpis: dict[str, float]


@dataclass(frozen=True)
class TrackedVersion:
    """A version of a model that the tool has."""

    number: int
    training_run: str
    notes: str
    made_by_pipeline: bool


@dataclass(frozen=True)
class FinishedTraining:
    """A training of the editor, as it leaves Nexus: how it learned, and never what it learned
    from."""

    code: str  # tells it apart from any other, for ever
    project: str
    model: str
    name: str
    created_by: str
    started_at: datetime
    finished_at: datetime
    settings: dict[str, str]
    curves: dict[str, list[tuple[int, float]]]  # "val_auc" -> step and value
    best: dict[str, float]
    # The model, when it is only trees or weights of XGBoost. Any other kind can have records of
    # customers inside, on purpose or not, so it stays in Nexus and this is None.
    file: Path | None


class Tracker(Protocol):
    """Every method raises ``TrackerDown`` when the tool does not answer."""

    name: str

    def check(self) -> None:
        """Only asks whether it answers."""

    def send_evaluation(self, evaluation: MeasuredVersion) -> str:
        """Records it and returns its id there. Sending it twice records it once."""

    def send_training(self, training: FinishedTraining) -> str:
        """Records it with its model and returns its id there. Twice records it once."""

    def register(self, project: str, model: str, training_run: str, notes: str) -> None:
        """Makes a version from a training that was sent. Twice makes one."""

    def set_stage(self, project: str, model: str, training_run: str, stage: str) -> None:
        """Nothing happens when the tool has no version made by that run."""

    def versions(self, project: str, model: str) -> list[TrackedVersion]:
        """The versions that are ready, in order."""


class TrackerLink:
    def __init__(self, tracker: Tracker) -> None:
        self.tracker = tracker
        self.next_turn = self.next_adoption = 0.0
        self.refused: set[tuple[str, int]] = set()  # left alone until the API starts again

    def turn(self, db: Session) -> None:
        """One pass, if it is time for one."""
        if time.monotonic() < self.next_turn:
            return
        self.next_turn = time.monotonic() + SECONDS
        try:
            self.tracker.check()
            steps = (self._send_evaluations, self._send_trainings, self._register)
            for step in (*steps, self._send_stages, self._adopt):
                step(db)
                db.commit()
            parts.heard(db, "mlflow", True)
        except TrackerDown as silence:
            db.rollback()
            log.info("%s is not answering: %s", self.tracker.name, silence)
            parts.heard(db, "mlflow", False)
        db.commit()

    def _send_evaluations(self, db: Session) -> None:
        refused = [one for kind, one in self.refused if kind == "evaluation"]
        waiting = (
            select(Evaluation)
            .where(
                Evaluation.status == "succeeded",
                Evaluation.mlflow_run_id.is_(None),
                Evaluation.id.not_in(refused),
            )
            .order_by(Evaluation.id)
            .limit(MOST_AT_ONCE)
        )
        for evaluation in db.scalars(waiting).all():
            try:
                evaluation.mlflow_run_id = self.tracker.send_evaluation(_measured(db, evaluation))
                db.commit()
            except TrackerRefused as no:
                log.warning("evaluation %s was refused: %s", evaluation.id, no)
                self.refused.add(("evaluation", evaluation.id))

    def _send_trainings(self, db: Session) -> None:
        refused = [one for kind, one in self.refused if kind == "training"]
        waiting = select(Training.id).where(
            Training.state == "finished",
            Training.run_id.is_(None),
            Training.model_file.is_not(None),
            Training.id.not_in(refused),
        )
        for number in db.scalars(waiting.order_by(Training.id).limit(MOST_AT_ONCE)).all():
            training = db.get(Training, number)
            about = _finished(db, training)
            if about.file is not None and not about.file.is_file():
                self.refused.add(("training", number))
                continue
            db.rollback()  # sending takes a while, and nobody has to wait for it
            try:
                run_id = self.tracker.send_training(about)
            except TrackerRefused as no:
                log.warning("training %s was refused: %s", number, no)
                self.refused.add(("training", number))
                continue
            # A version can be being made from it right now, so only this is written.
            db.execute(update(Training).where(Training.id == number).values(run_id=run_id))
            db.commit()

    def _register(self, db: Session) -> None:
        waiting = select(Training).where(
            Training.version_id.is_not(None),
            Training.run_id.is_not(None),
            Training.is_registered.is_(False),
        )
        for training in db.scalars(waiting.order_by(Training.id).limit(MOST_AT_ONCE)).all():
            if ("version", training.version_id) in self.refused:
                continue
            version, model = training.version, training.model
            version.training_run = version.training_run or training.run_id
            db.commit()  # before it is there, so it is never brought back as another version
            project = db.get(Project, model.project_id).key
            try:
                self.tracker.register(project, model.key, training.run_id, version.notes)
            except TrackerRefused as no:
                log.warning("version %s was refused: %s", version.id, no)
                self.refused.add(("version", version.id))
                continue
            training.is_registered = True
            db.commit()

    def _send_stages(self, db: Session) -> None:
        waiting = select(ModelVersion).where(
            ModelVersion.training_run.is_not(None),
            ModelVersion.mlflow_stage.is_distinct_from(ModelVersion.stage),
        )
        # Production goes last, so it always ends on the version that has it now.
        for version in sorted(db.scalars(waiting).all(), key=lambda v: v.stage == "production"):
            if ("version", version.id) in self.refused:
                continue
            model = version.model
            project = db.get(Project, model.project_id).key
            try:
                self.tracker.set_stage(project, model.key, version.training_run, version.stage)
            except TrackerRefused as no:
                log.warning("the stage of version %s was refused: %s", version.id, no)
                self.refused.add(("version", version.id))
                continue
            version.mlflow_stage = version.stage
            db.commit()

    def _adopt(self, db: Session) -> None:
        """Versions that someone registered from a notebook."""
        if time.monotonic() < self.next_adoption:
            return
        self.next_adoption = time.monotonic() + ADOPT_SECONDS
        for model in db.scalars(select(Model)).all():
            known = {version.training_run for version in model.versions}
            project = db.get(Project, model.project_id).key
            for there in self.tracker.versions(project, model.key):
                if there.training_run in known:
                    continue
                # Those of a pipeline are written down when its run ends. One can still be left:
                # when someone stops the run while the block is ending.
                if there.made_by_pipeline and _is_going(db, model):
                    continue
                adopt_version(
                    db,
                    model,
                    number=there.number,
                    run_id=there.training_run,
                    by=self.tracker.name,
                    notes=there.notes or f"Registered in {self.tracker.name}.",
                )


def _measured(db: Session, evaluation: Evaluation) -> MeasuredVersion:
    version = evaluation.model_version
    return MeasuredVersion(
        id=evaluation.id,
        project=db.get(Project, evaluation.project_id).key,
        model=evaluation.model.key,
        name=evaluation.name,
        version=version.version if version else None,
        file=evaluation.upload.filename,
        created_by=evaluation.created_by,
        created_at=aware(evaluation.created_at),
        finished_at=aware(evaluation.finished_at or evaluation.created_at),
        kpis={
            kpi["name"]: kpi["value"]
            for kpi in evaluation.report["kpis"]
            if kpi["value"] is not None and math.isfinite(kpi["value"])
        },
    )


def _finished(db: Session, training: Training) -> FinishedTraining:
    model, results = training.model, training.results
    learned = training.learned_from
    first, last = learned["days"]["train"]
    settings = training.recipe["settings"] | {
        "script": training.recipe["train"],
        "customers": learned["rows"]["train"],
        "trained_on": f"{first} to {last}",
        "training_set": f"{learned['table']}, version {learned['number']}",
        "code": Path(training.archive).name.split(".")[0],
    }
    if not training.model_file.endswith(CLEAN):
        settings["model_file"] = "Only in Nexus"
    measures = ("train_auc", "train_logloss", "val_auc", "val_logloss")
    parts = {"train": "train", "validation": "val"}
    return FinishedTraining(
        code=training.code,
        project=db.get(Project, model.project_id).key,
        model=model.key,
        name=f"Run {training.number}",
        created_by=training.created_by,
        started_at=aware(training.started_at or training.created_at),
        finished_at=aware(training.finished_at),
        settings={name: str(value)[:500] for name, value in settings.items()},
        curves={
            name: [(point["step"], point[name]) for point in training.points] for name in measures
        }
        if training.points
        else {},
        best={
            f"{short}_{name}": value
            for part, short in parts.items()
            for name, value in results.get(part, {}).items()
        },
        file=files.root() / training.model_file if training.model_file.endswith(CLEAN) else None,
    )


def _is_going(db: Session, model: Model) -> bool:
    going = select(PipelineRun.id).join(Pipeline).where(Pipeline.model_id == model.id)
    unfinished = PipelineRun.state.in_(MOVING) | PipelineRun.is_collected.is_(False)
    return db.scalar(going.where(unfinished).limit(1)) is not None


def get_tracker() -> Tracker | None:
    """The tool of this installation; None when it has none."""
    return _connect()


@lru_cache
def _connect() -> Tracker | None:
    settings = get_settings()
    if not settings.mlflow_url:
        return None
    from nexus_api.mlflow_tracker import MlflowTracker

    return MlflowTracker.connect(settings)

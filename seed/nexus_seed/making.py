"""How the sample model goes on being made: its files, trainings that really run, a version that
waits for the yes of an owner, and the scores of every customer.

The code runs in this process's own runner, not in the one of Nexus, and everything is written in
one transaction: the Nexus that is running never sees a training that is still to do.
"""

import os
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

import httpx
from nexus_api import clock
from nexus_api.making import jobs as port
from nexus_api.making import production, recipe, scoring, trainings, versions, workspace
from nexus_api.making.folder_jobs import FolderJobs
from nexus_api.making.jobs import JobRunner
from nexus_api.models import Model, Project, Workspace
from nexus_api.pipelines import datasets
from nexus_api.training import MlflowRuns, RunSource, SourceUnavailable
from nexus_runner.supervisor import Supervisor
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_seed import seed
from nexus_seed.story import MODEL

MOST_SECONDS = 240  # that one job can take here


@dataclass(frozen=True)
class Try:
    """What a person changed before pressing Train."""

    kind: str
    settings: dict[str, Any]
    notes: str | None = None  # it also makes a version


TRIES = [
    Try("trees", {"max_depth": 2, "eta": 0.1}),
    Try("trees", {"max_depth": 6, "eta": 0.1, "min_child_weight": 1}),
    Try("network", {"layers": [32, 16], "epochs": 60}),
    Try("network", {"layers": [16], "epochs": 60}),
    Try("pytorch", {"layers": [32, 16], "epochs": 60}),
    Try("trees", {"max_depth": 3, "eta": 0.06}, notes="Three questions per tree, made in Nexus."),
]


class Failed(RuntimeError):
    """The sample could not be made; the text says why."""


class Runner:
    """Runs the code here. ``open`` puts it in the place of the runner of Nexus."""

    def __init__(self, folder: Path) -> None:
        for name in ("jobs", "work"):
            (folder / name).mkdir()
        self.port = FolderJobs(folder / "jobs")
        self.supervisor = Supervisor(folder / "jobs", folder / "work", alone=False)
        self.supervisor.turn()

    @classmethod
    @contextmanager
    def open(cls) -> Iterator["Runner"]:
        before = port._connect
        with TemporaryDirectory(prefix="nexus-seed-") as folder:
            made = cls(Path(folder))
            port._connect = lambda: made.port
            try:
                yield made
            finally:
                port._connect = before

    def finish(self, look: Callable[[JobRunner], None], is_over: Callable[[], bool]) -> timedelta:
        """Until it is over. How long it took."""
        began = time.monotonic()
        while True:
            look(self.port)
            if is_over():
                return timedelta(seconds=time.monotonic() - began)
            if time.monotonic() - began > MOST_SECONDS:
                raise Failed("the code of the sample took too long")
            self.supervisor.turn()
            time.sleep(0.05)


def add(db: Session, say=print) -> None:
    """The files, trainings and version of the sample model, if it has no files yet."""
    project, seeded = seed.find(db)
    model = db.scalar(select(Model).where(Model.project_id == project.id, Model.key == MODEL))
    if model is None or db.scalar(select(Workspace.id).where(Workspace.model_id == model.id)):
        return
    untouched = not seed.used_by_people(db, project, seeded)
    say("Training the sample model in Nexus, really:")
    try:
        with Runner.open() as runner:
            _make(db, project, model, runner, _first_moment(db, project), say)
    except Exception:
        db.rollback()  # all of it, or nothing
        raise
    if untouched:
        db.flush()
        seeded.last_audit_id = seed.last_line(db, project)
    db.commit()


def _first_moment(db: Session, project: Project) -> datetime:
    """After the training set and the newest features, and never in the future."""
    found = datasets.tables_of(db, project.id).values()
    made = [version.created_at for one in found for version in one.versions]
    if not made:
        raise Failed("the sample has no data to learn from")
    latest = clock.now() - timedelta(minutes=len(TRIES) * 3 + 6)
    return min(clock.aware(max(made)) + timedelta(minutes=10), latest)


def _make(
    db: Session, project: Project, model: Model, runner: Runner, moment: datetime, say
) -> None:
    trainer, owner, source = seed.TRAINER, seed.OWNER, _source(project)
    with clock.pretend(moment):
        workspace.create(db, project, model, trainer)
        db.flush()
    version = None
    for number, one in enumerate(TRIES, 1):
        with clock.pretend(moment + timedelta(minutes=number * 3)):
            began = clock.now()
            _change(db, project, model, one, trainer)
            training = trainings.start(db, project, model, trainer, source)
            training.started_at = began
            took = runner.finish(
                lambda port, t=training: trainings.advance(db, port, t),
                lambda t=training: t.state not in trainings.MOVING,
            )
            if training.state != "finished":
                raise Failed(f"{training.recipe['settings']}: {training.problem}")
            training.finished_at = began + took
            what = trainings.out(training, can_edit=True)
            say(f"  Run {training.number}: {what['what']}, AUC {what['validation']['auc']:.1%}")
        if one.notes is not None:
            with clock.pretend(training.finished_at + timedelta(minutes=1)):
                version = _version(db, project, model, runner, training, one.notes, trainer)
            say(f"  version {version.version} is made, and waits for the yes of an owner")
    with clock.pretend(clock.aware(version.created_at) + timedelta(minutes=1)):
        production.ask(db, project, model, version, owner, trainer, None)
        _score(db, version, runner, trainer)


def _source(project: Project) -> RunSource | None:
    """MLflow, when it answers: the numbers of the trainings go on after its own."""
    address = os.environ.get("MLFLOW_TRACKING_URI")
    if not address:
        return None
    names = ("MLFLOW_TRACKING_USERNAME", "MLFLOW_TRACKING_PASSWORD")
    who = tuple(os.environ.get(name, "") for name in names)
    source = MlflowRuns(httpx.Client(base_url=address, auth=who, timeout=10))
    try:
        source.runs(project.key, MODEL)
        return source
    except SourceUnavailable:
        return None


def _change(db: Session, project: Project, model: Model, one: Try, by: str) -> None:
    """The kind, and the settings in ``nexus.yaml``, as a person would write them."""
    space, _ = workspace.set_kind(db, project, model, one.kind, by)
    db.flush()
    db.refresh(space, ["files"])
    file = next(file for file in space.files if file.path == recipe.FILE)
    known = recipe.read(workspace.texts(space), model.model_type)
    if unknown := set(one.settings) - set(known.settings):
        raise Failed(f"{recipe.FILE} has no {', '.join(sorted(unknown))}")
    wanted = known.model_copy(update={"settings": known.settings | one.settings})
    if (text := recipe.write(wanted)) != file.text:
        workspace.save(db, project, model, recipe.FILE, text, file.version, by)
        db.flush()


def _version(db: Session, project, model, runner: Runner, training, notes: str, by: str):
    versions.start(db, project, model, training, notes, by)
    runner.finish(
        lambda port: versions.advance(db, port, training),
        lambda: training.making["state"] != "running",
    )
    if training.making["state"] != "done":
        raise Failed(training.making["problem"])
    db.flush()
    return training.version


def _score(db: Session, version, runner: Runner, by: str) -> None:
    one = scoring.ask(db, version, by)
    runner.finish(
        lambda port: scoring.advance(db, port, one), lambda: one.state not in scoring.MOVING
    )
    if one.state != "finished":
        raise Failed(one.problem)

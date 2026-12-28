"""Scores of every customer of a day, and of one customer, with a version made in the editor.

Every time new features arrive Nexus scores with the version in production, without anybody asking.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any
from uuid import uuid4

from nexus_blocks import lake
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api import audit
from nexus_api.clock import now
from nexus_api.deps import fail
from nexus_api.making import versions
from nexus_api.making.jobs import ENDED, JobRunner, get_runner
from nexus_api.making.recipe import Recipe
from nexus_api.models import (
    Dataset,
    DatasetVersion,
    Model,
    ModelVersion,
    Project,
    Scoring,
    Training,
)
from nexus_api.pipelines import datasets
from nexus_api.pipelines.show import when

MOVING = ("waiting", "running")
NEXUS = "Nexus"
BROKEN = "The scores stopped because of a problem in Nexus. Try again."
LOST = "The place where the code runs stopped {} times. An editor can score again."
MOST_TRIES = 3
FAILED = "The code of this version failed with these customers. An editor can score again."
PATIENCE_SECONDS, LOOK_SECONDS = 45, 0.1


# What it scores with ---------------------------------------------------------------


def training_of(db: Session, version: ModelVersion) -> Training | None:
    return db.scalar(select(Training).where(Training.version_id == version.id))


def features_of(db: Session, training: Training) -> DatasetVersion | None:
    """The newest version of the table of gold that the model learned from."""
    table = db.scalar(
        select(Dataset).where(
            Dataset.project_id == training.model.project_id,
            Dataset.key == training.learned_from["features"]["key"],
        )
    )
    return datasets.current(table) if table else None


@dataclass(frozen=True)
class Customers:
    """The rows of the newest day of a table of gold."""

    day: date
    ids: list[str]
    rows: Any  # without the ids: the code never gets them
    id: str
    day_column: str

    def write(self, target: Path) -> None:
        from pyarrow import parquet

        parquet.write_table(self.rows, target)

    def only(self, customer: str) -> Customers | None:
        if customer not in self.ids:
            return None
        at = self.ids.index(customer)
        return Customers(self.day, [customer], self.rows.slice(at, 1), self.id, self.day_column)


def _learned(training: Training, newest: DatasetVersion) -> DatasetVersion | None:
    """The version of that table that the model learned from."""
    number = training.learned_from["features"]["number"]
    made = (v for v in newest.dataset.versions if v.layer == newest.layer and v.number == number)
    return next(made, None)


def columns_of(training: Training, newest: DatasetVersion) -> list[str]:
    """The columns that the model learned from, in their order. The new ones are not for it."""
    learned = _learned(training, newest) or newest
    return [column["name"] for column in learned.columns]


def _what_changed(training: Training, newest: DatasetVersion) -> str | None:
    """Why the features of today are not those that the model learned from."""
    learned = _learned(training, newest)
    if learned is None or learned.id == newest.id:
        return None
    now_there = {column["name"]: column["type"] for column in newest.columns}
    before, after = learned.detail.get("origins"), newest.detail.get("origins")
    gone, different = [], []
    for column in learned.columns:
        name = column["name"]
        if name not in now_there:
            gone.append(name)
        elif column["type"] != now_there[name]:
            different.append(name)
        elif before and after and before.get(name) != after.get(name):
            different.append(name)
    said = []
    if gone:
        said.append(f"no longer has {_some(gone)}")
    if different:
        said.append(f"now takes {_some(different)} from another place or in another way")
    if not said:
        return None
    return (
        f"{newest.dataset.name} {' and '.join(said)}, and this version learned with it. Put it "
        "back as it was in Data and features, or train a new version."
    )


def _some(names: list[str], most: int = 3) -> str:
    more = f" and {len(names) - most} more" if len(names) > most else ""
    return ", ".join(names[:most]) + more


def newest_day(version: DatasetVersion, columns: list[str]) -> Customers:
    import pyarrow.compute as pc
    from pyarrow import dataset, parquet

    made = lake.open_folder(version.address)
    if made is None:
        raise lake.LakeError("The files of the features are no longer there.")
    id, day, path = made.manifest["id"], made.manifest["day"], made.file()
    last = pc.max(parquet.read_table(path, columns=[day]).column(day))
    rows = dataset.dataset(path).to_table(columns=columns, filter=dataset.field(day) == last)
    return Customers(last.as_py(), rows.column(id).to_pylist(), rows.drop([id]), id, day)


def why_not(db: Session, version: ModelVersion) -> str | None:
    training = training_of(db, version)
    if training is None or training.model_file is None:
        return (
            f"Version {version.version} was not made in the editor, so Nexus cannot score with it "
            "here. A pipeline can."
        )
    features = features_of(db, training)
    if features is None:
        return "The table with its features is no longer there."
    return _what_changed(training, features)


def why_stopped(db: Session, live: ModelVersion | None) -> str | None:
    """Why Nexus no longer scores with the version in production, when it is one of its own."""
    if live is None or training_of(db, live) is None:
        return None
    return why_not(db, live)


# Every customer ---------------------------------------------------------------


def ask(db: Session, version: ModelVersion, by: str) -> Scoring:
    if no := why_not(db, version):
        raise fail(409, "cannot-score", no)
    going = select(Scoring).where(Scoring.version_id == version.id, Scoring.state.in_(MOVING))
    if db.scalar(going.limit(1)) is not None:
        raise fail(409, "already-scoring", "This version is already scoring the customers.")
    scoring = Scoring(
        version=version,
        code=uuid4().hex,
        state="waiting",
        features=features_of(db, training_of(db, version)),
        created_by=by,
        created_at=now(),
    )
    db.add(scoring)
    model = version.model
    audit.record(
        db,
        by,
        "scoring.started",
        project=db.get(Project, model.project_id),
        target=f"{model.key} v{version.version}",
    )
    db.flush()
    return scoring


def ask_for_new_features(db: Session) -> None:
    """With each version in production, the features that it has not scored yet, once."""
    live = select(Training).join(ModelVersion, ModelVersion.id == Training.version_id)
    for training in db.scalars(live.where(ModelVersion.stage == "production")).all():
        features = features_of(db, training)
        if features is None:
            continue
        known = select(Scoring.id).where(
            Scoring.version_id == training.version_id,
            (Scoring.features_id == features.id) | Scoring.state.in_(MOVING),
        )
        is_new = db.scalar(known.limit(1)) is None
        if is_new and why_not(db, training.version) is None:
            ask(db, training.version, NEXUS)


def job_of(scoring: Scoring) -> str:
    return f"day-{scoring.code}"


def advance(db: Session, runner: JobRunner, scoring: Scoring) -> None:
    training = training_of(db, scoring.version)
    if training is None or training.model_file is None or scoring.features is None:
        _end(scoring, "failed", "The model or its features are no longer there.")
        return
    progress = runner.progress(job_of(scoring))
    if progress.was_lost if progress else scoring.state != "waiting":
        _again(runner, scoring)
    elif progress is None:
        customers = newest_day(scoring.features, columns_of(training, scoring.features))
        runner.start(_job(job_of(scoring), training, customers))
        scoring.day, scoring.rows = customers.day, len(customers.ids)
    elif progress.state not in ENDED:
        scoring.state = progress.state
    elif progress.state != "finished":
        _end(scoring, "failed", FAILED)
    else:
        _keep(db, runner, scoring, training)


def _again(runner: JobRunner, scoring: Scoring) -> None:
    """The place where the code runs stopped, as when it is updated: the code is not to blame."""
    runner.forget(job_of(scoring))
    scoring.tries += 1
    if scoring.tries < MOST_TRIES:
        scoring.state = "waiting"
    else:
        _end(scoring, "failed", LOST.format(MOST_TRIES))


def _job(id: str, training: Training, customers: Customers):
    return versions.scoring_job(
        id, training, Recipe.model_validate(training.recipe), customers.write
    )


def _keep(db: Session, runner: JobRunner, scoring: Scoring, training: Training) -> None:
    """The scores go to gold, beside the code of each customer."""
    import pyarrow as pa
    from nexus_blocks.tables import Writer

    customers = newest_day(scoring.features, columns_of(training, scoring.features))
    try:
        scores = versions.scores_in(runner.left(job_of(scoring)), len(customers.ids))
    except ValueError as wrong:
        _end(scoring, "failed", str(wrong))
        return
    model = training.model
    project = db.get(Project, model.project_id)
    folder = lake.predictions_folder(
        project.key, model.key, scoring.version.version, customers.day, scoring.code
    )
    table = pa.table(
        {
            customers.id: customers.ids,
            customers.day_column: customers.rows.column(customers.day_column),
            "score": pa.array(scores.to_numpy()),
        }
    )

    def write(draft: lake.Draft) -> lake.Version:
        writer = Writer()
        with draft.add(lake.PART) as path, writer.to(path):
            writer.add(table)
        return draft.finish(rows=writer.rows, columns=writer.columns())

    source = lake.open_folder(scoring.features.address)
    about = {
        "layer": "gold",
        "project": project.key,
        "table": f"{model.key}-predictions",
        "model_version": scoring.version.version,
        "id": customers.id,
        "day": customers.day_column,
        "sources": [
            {
                "layer": "gold",
                "table": scoring.features.dataset.key,
                "version": scoring.features.number,
                **source.as_source(),
            }
        ],
        "made_by": scoring.created_by,
    }
    lake.write_folder(folder, write, recipe=lake.recipe_of(scoring=scoring.code), **about)
    scoring.address, scoring.average = folder, round(float(scores.mean()), 6)
    _end(scoring, "finished")


def _end(scoring: Scoring, state: str, problem: str | None = None) -> None:
    scoring.state, scoring.problem, scoring.finished_at = state, problem, now()


def broke(scoring: Scoring) -> None:
    _end(scoring, "failed", BROKEN)


def out(scoring: Scoring) -> dict[str, Any]:
    return {
        "id": scoring.id,
        "version": scoring.version.version,
        "state": scoring.state,
        "day": scoring.day.isoformat() if scoring.day else None,
        "rows": scoring.rows,
        "average": scoring.average,
        "address": scoring.address,
        "by": scoring.created_by,
        "created_at": when(scoring.created_at),
        "problem": scoring.problem,
    }


def of_model(db: Session, model: Model, most: int = 10) -> list[Scoring]:
    return db.scalars(
        select(Scoring)
        .join(ModelVersion, ModelVersion.id == Scoring.version_id)
        .where(ModelVersion.model_id == model.id)
        .order_by(Scoring.id.desc())
        .limit(most)
    ).all()


# One customer ---------------------------------------------------------------


def some_customer(db: Session, version: ModelVersion) -> str:
    return _customers(db, version)[1].ids[0]


def _customers(db: Session, version: ModelVersion) -> tuple[Training, Customers]:
    if no := why_not(db, version):
        raise fail(409, "cannot-score", no)
    training = training_of(db, version)
    try:
        features = features_of(db, training)
        return training, newest_day(features, columns_of(training, features))
    except lake.LakeError as gone:
        raise fail(409, "cannot-score", str(gone)) from gone


def one_customer(db: Session, version: ModelVersion, customer: str) -> dict[str, Any]:
    """Scores a customer now, and waits for it. Nothing is kept."""
    began = time.monotonic()
    training, everyone = _customers(db, version)
    found = everyone.only(customer.strip())
    if found is None:
        said = f"There is no customer with that code on {everyone.day:%d %b %Y}."
        raise fail(404, "no-customer", said)
    runner = get_runner()
    if runner is None or runner.libraries() is None:
        message = "The place where the code runs is not on. Try again in a moment."
        raise fail(503, "not-ready", message)
    job = f"one-{uuid4().hex}"
    asked = _job(job, training, found)
    db.rollback()  # the database is not kept busy while the code runs
    try:
        runner.start(asked)
        while (progress := runner.progress(job)) and progress.state not in ENDED:
            if time.monotonic() - began > PATIENCE_SECONDS:
                runner.stop(job)
                # Not 504: in AWS that one means that the server is off (stacks/server/entrance.tf).
                raise fail(503, "too-slow", "It took too long. Try again in a moment.")
            time.sleep(LOOK_SECONDS)
        if progress is None or progress.state != "finished":
            raise fail(409, "failed", "The code of this version failed with this customer.")
        try:
            score = float(versions.scores_in(runner.left(job), 1).iloc[0])
        except ValueError as wrong:
            raise fail(409, "failed", str(wrong)) from wrong
    finally:
        runner.forget(job)
    return {
        "customer": found.ids[0],
        "probability": score,
        "day": found.day.isoformat(),
        "seconds": round(time.monotonic() - began, 1),
    }

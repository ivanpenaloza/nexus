"""Tables of a project: how they are made, how a file arrives, and how they are told to people.

Nothing here ends the transaction: who calls it does, once everything is written down.
"""

from __future__ import annotations

import logging
import tempfile
from pathlib import Path
from typing import Any, BinaryIO

from fastapi import HTTPException
from nexus_blocks import bronze, lake, reading, templates
from nexus_blocks.rules import Rules
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api import audit
from nexus_api.clock import now
from nexus_api.config import get_settings
from nexus_api.deps import fail
from nexus_api.models import (
    Dataset,
    DatasetVersion,
    Model,
    ModelVersion,
    PipelineRun,
    Project,
    Training,
    WaitingTrainingSet,
)
from nexus_api.pipelines import calendar, datasets, publish, show, sync

log = logging.getLogger(__name__)

OF_A_MODEL = "training-"

# Creating them ---------------------------------------------------------------


def find(db: Session, project: Project, key: str) -> Dataset:
    found = db.scalar(select(Dataset).where(Dataset.project_id == project.id, Dataset.key == key))
    if found is None:
        raise fail(404, "not-found", "This project has no such table.")
    return found


def rules_of(asked: dict[str, Any]) -> Rules:
    try:
        return Rules(**asked)
    except ValidationError as wrong:
        said = wrong.errors()[0]["msg"].removeprefix("Value error, ")
        raise fail(422, "bad-rules", said[:1].upper() + said[1:] + ".") from wrong


def _new(db: Session, project: Project, name: str, **about: Any) -> Dataset:
    name = name.strip()
    key = about.pop("key", None) or publish.key_of(name)
    if not key:
        raise fail(422, "bad-name", "The name needs at least one letter or digit.")
    if key.endswith(lake.RESERVED):
        raise fail(422, "bad-name", "Names that end like that are for what Nexus writes itself.")
    if about["kind"] != "training" and key.startswith(OF_A_MODEL):
        message = "Names that begin with Training are for the training sets that Nexus makes."
        raise fail(422, "bad-name", message)
    taken = select(Dataset.id).where(Dataset.project_id == project.id, Dataset.key == key)
    if db.scalar(taken):
        raise fail(409, "name-taken", "This project already has a table with that name.")
    dataset = Dataset(project=project, key=key, name=name, **({"folder": key} | about))
    db.add(dataset)
    return dataset


def create(
    db: Session, project: Project, name: str, description: str, rules: Rules, by: str
) -> Dataset:
    pipeline = datasets.clean_pipeline(db, project, by)
    dataset = _new(
        db,
        project,
        name,
        kind="table",
        description=description.strip(),
        rules=rules.model_dump(),
        pipeline=pipeline,
        created_by=by,
    )
    _said(db, dataset, by, "table.created")
    return dataset


def create_shared(
    db: Session, project: Project, name: str, description: str, about: dict[str, Any], by: str
) -> Dataset:
    """A table in gold and the pipeline that makes it, which starts at once if it can."""
    datasets.hold(db, project.id)
    _check_joined(db, project, about)
    dataset = _new(db, project, name, kind="shared", description=description.strip(), created_by=by)
    dataset.pipeline = datasets.add_pipeline(
        db,
        project,
        f"Make {dataset.name}"[:120],
        "Joins clean tables into one in gold, each time that one of them changes.",
        templates.joining(dataset.key, **about),
        by,
    )
    _said(db, dataset, by, "table.created")
    db.flush()
    _start(db, dataset, by)
    return dataset


def change_shared(
    db: Session,
    project: Project,
    dataset: Dataset,
    about: dict[str, Any],
    then: tuple[Model, dict[str, Any]] | None,
    by: str,
) -> None:
    """Other sources or features for a table in gold. ``then`` is the training set to prepare as
    soon as it is ready, also when nobody is looking."""
    if dataset.kind != "shared" or dataset.pipeline is None:
        raise fail(409, "not-shared", "Only tables of gold are made from others.")
    datasets.hold(db, project.id)
    _check_joined(db, project, about)
    definition = templates.joining(dataset.key, **about)
    if dataset.pipeline.current.definition != definition:
        publish.add_version(db, dataset.pipeline, definition, by=by)
        _said(db, dataset, by, "table.features-changed")
    db.flush()
    if not _start(db, dataset, by):
        raise fail(
            409, "no-data", "One of those tables has no good version yet. Look at it in Data."
        )
    if then is not None:
        model, settings = then
        db.merge(
            WaitingTrainingSet(
                dataset_id=dataset.id,
                model_id=model.id,
                settings=settings,
                created_by=by,
                created_at=now(),
            )
        )


def prepare_waiting(db: Session, run: PipelineRun) -> None:
    """When a table of gold ends, the training set that someone asked for with it."""
    waiting = db.scalar(
        select(WaitingTrainingSet)
        .join(Dataset, Dataset.id == WaitingTrainingSet.dataset_id)
        .where(Dataset.pipeline_id == run.pipeline_id, Dataset.kind == "shared")
    )
    if waiting is None or run.version_id != run.pipeline.current.id:
        return  # an older recipe ended; the one that was asked for is still to come
    db.delete(waiting)
    model = db.get(Model, waiting.model_id)
    if run.state != "succeeded" or model is None:
        return
    try:
        prepare_training(db, run.pipeline.project, model, waiting.settings, waiting.created_by)
    except HTTPException:
        log.warning("the training set of %s could not be prepared", model.key)


def _check_joined(db: Session, project: Project, about: dict[str, Any]) -> None:
    """Only clean tables that can be joined, and none that knows the answer."""
    tables = {d.key: d for d in datasets.tables_of(db, project.id).values() if d.kind == "table"}
    keys = [about["base"], *(one["table"] for one in about["tables"])]
    if len(set(keys)) != len(keys):
        raise fail(422, "bad-tables", "Each table can be joined only once.")
    for key in keys:
        if key not in tables:
            raise fail(404, "not-found", f"This project has no table called {key} in silver.")
        rules = Rules(**tables[key].rules)
        if not rules.id or not rules.day:
            message = f"{tables[key].name} has no customer or no day, so it cannot be joined."
            raise fail(422, "bad-tables", message)
        if rules.outcome:
            message = f"{tables[key].name} says what happened later, so a model could see the "
            raise fail(422, "bad-tables", message + "future. Use it only in training sets.")


def prepare_training(
    db: Session, project: Project, model: Model, about: dict[str, Any], by: str
) -> Dataset:
    """The training set of a model. Asking again with other settings changes its pipeline."""
    tables = datasets.tables_of(db, project.id)
    features, outcomes = tables.get(about["features"]), tables.get(about["outcomes"])
    if features is None or features.kind != "shared":
        raise fail(404, "not-found", "Choose a table of gold with the features.")
    if outcomes is None or outcomes.kind != "table" or not outcomes.rules.get("outcome"):
        raise fail(422, "bad-tables", "Choose a table of silver that says what happened later.")
    definition = templates.training_set(**about)
    dataset = next((d for d in tables.values() if _is_of(d, model)), None)
    if dataset is None:
        name = f"Training set of {model.name}"[:120]
        dataset = _new(
            db,
            project,
            name,
            key=f"{OF_A_MODEL}{model.key}"[:63].strip("-"),
            kind="training",
            folder=model.key,
            created_by=by,
        )
        said = "Joins the features with what happened later, and separates the test."
        dataset.pipeline = datasets.add_pipeline(db, project, name, said, definition, by, model)
        _said(db, dataset, by, "table.created")
    elif dataset.pipeline.current.definition != definition:
        publish.add_version(db, dataset.pipeline, definition, by=by)
    db.flush()
    if not _start(db, dataset, by):
        message = "One of those tables has no good version yet. Look at it in Data."
        raise fail(409, "no-data", message)
    return dataset


def _is_of(dataset: Dataset, model: Model) -> bool:
    return dataset.kind == "training" and dataset.folder == model.key


def _start(db: Session, dataset: Dataset, by: str) -> bool:
    definition = dataset.pipeline.current.definition
    settings = datasets.settings_for(definition, datasets.tables_of(db, dataset.project_id))
    if settings is None:
        return False
    datasets.ask(db, dataset.pipeline, settings, by, f"{by} asked for {dataset.name}.")
    return True


def _said(db: Session, dataset: Dataset, by: str, action: str, **detail: Any) -> None:
    about = {"table": dataset.key} | detail
    audit.record(db, by, action, project=dataset.project, target=dataset.name, **about)


# Files ---------------------------------------------------------------


def look(content: BinaryIO, filename: str) -> dict[str, Any]:
    """What the columns of a file seem to be. Nothing of it is kept."""
    _check_size(content)
    with tempfile.NamedTemporaryFile(suffix=Path(filename).suffix.lower()) as copy:
        while piece := content.read(1024 * 1024):
            copy.write(piece)
        copy.flush()
        try:
            return bronze.look(Path(copy.name))
        except reading.Unreadable as wrong:
            raise fail(422, "unreadable-file", str(wrong)) from wrong


def _check_size(content: BinaryIO) -> None:
    limit = get_settings().max_upload_mb
    size = content.seek(0, 2)
    content.seek(0)
    if size > limit * 1024 * 1024:
        raise fail(413, "too-large", f"The file is larger than {limit} MB.")


def upload(
    db: Session, dataset: Dataset, content: BinaryIO, filename: str, by: str
) -> DatasetVersion:
    """Keeps a file in bronze as it arrived, and asks for the run that cleans it."""
    if dataset.kind != "table":
        raise fail(409, "not-uploaded", "Nexus makes this table from others, without files.")
    _check_size(content)
    # Two people can upload at once: the second one waits here and takes the next number.
    db.refresh(dataset, with_for_update={"key_share": True})
    db.refresh(dataset, ["versions"])
    rules = Rules(**dataset.rules)
    _refuse_twice(dataset, bronze.sha256_of(content), rules)
    known = max((v.number for v in dataset.versions if v.layer == "bronze"), default=0)
    project = dataset.project.key
    number = max(known, lake.last_number("bronze", project, dataset.key)) + 1
    try:
        made = bronze.keep(
            content,
            project=project,
            table=dataset.key,
            number=number,
            filename=filename[:255],
            rules=rules,
            arrived=calendar.day_of(now(), get_settings().timezone),
            by=by,
        )
    except reading.Unreadable as wrong:
        raise fail(422, "unreadable-file", str(wrong)) from wrong
    pipeline = datasets.clean_pipeline(db, dataset.project, by)
    dataset.pipeline = pipeline
    version = datasets.add_version(db, dataset, made, run=None)
    step = pipeline.current.definition["steps"][0]["id"]
    version.run = datasets.start(
        db,
        pipeline,
        {step: {"table": dataset.key, "number": number}},
        by,
        f"{by} uploaded {filename}, version {number} of {dataset.name}.",
    )
    _said(db, dataset, by, "table.file-uploaded", version=number, rows=made.manifest["rows"])
    return version


def _refuse_twice(dataset: Dataset, fingerprint: str, rules: Rules) -> None:
    """The same file is not kept twice, unless its rules changed or it never became clean."""
    clean = {version.number for version in dataset.versions if version.layer == "silver"}
    for version in dataset.versions:
        if version.layer != "bronze" or version.fingerprint != fingerprint:
            continue
        is_going = version.run is not None and version.run.state in sync.MOVING
        if Rules(**version.rules) == rules and (version.number in clean or is_going):
            message = f"This file is already here: it is version {version.number}."
            raise fail(409, "already-here", message)


def again(db: Session, dataset: Dataset, number: int, by: str) -> DatasetVersion:
    """The same file with the rules of today, as a new version: the old one never changes."""
    version = next((v for v in dataset.versions if (v.layer, v.number) == ("bronze", number)), None)
    if version is None:
        raise fail(404, "not-found", "This table has no such version.")
    others = [v.number for v in dataset.versions if v.layer == "silver" and v.number > number]
    if others and not dataset.rules["adds"]:
        message = f"Each file of this table has everything, and version {others[-1]} came later. "
        raise fail(409, "not-newest", message + "Clean that one again.")
    try:
        path = lake.open_folder(version.address).file()
    except (lake.LakeError, AttributeError) as wrong:
        raise fail(409, "file-gone", "The file of this version is no longer there.") from wrong
    with path.open("rb") as content:
        return upload(db, dataset, content, version.detail["filename"], by)


def change_rules(db: Session, dataset: Dataset, rules: Rules, by: str) -> None:
    """For the files that arrive from now on. Those already here keep the rules they had."""
    if dataset.kind != "table":
        raise fail(409, "not-uploaded", "Only tables that are uploaded have rules.")
    if rules.model_dump() == dataset.rules:
        return
    dataset.rules = rules.model_dump()
    _said(db, dataset, by, "table.rules-changed")


# As people see them ---------------------------------------------------------------


def _problem_of(version: DatasetVersion) -> str | None:
    run = version.run
    if run is None or run.state in sync.MOVING or run.state == "succeeded":
        return None
    if run.state == "stopped":
        return "Someone stopped the run."
    return show.run_brief(run)["problem"]


def _state(dataset: Dataset, shown: list[DatasetVersion]) -> tuple[str, str | None]:
    """Where a table is now: empty, moving, ready or stopped; and why it stopped."""
    if dataset.kind == "table":
        arrived = datasets.current(dataset, "bronze")
        if arrived is None:
            return "empty", None
        if arrived.number in {v.number for v in shown}:
            return "ready", None
        if arrived.run is not None and arrived.run.state in sync.MOVING:
            return "moving", None
        return "stopped", _problem_of(arrived)
    return ("ready" if shown else "empty"), None


def out(db: Session, dataset: Dataset, everything: dict[str, Dataset]) -> dict[str, Any]:
    layer = datasets.LAYER_OF[dataset.kind]
    good = [version for version in dataset.versions if version.layer == layer]
    state, problem = _state(dataset, good)
    version, pipeline = datasets.current(dataset), dataset.pipeline
    if dataset.kind != "table" and pipeline is not None:
        runs = show.newest_runs(db, pipeline.id, 1)
        if runs and runs[-1].state in sync.MOVING:
            state = "moving"
        elif runs and runs[-1].state in ("failed", "stopped"):
            state = "stopped"
            problem = show.run_brief(runs[-1])["problem"] or "Someone stopped the run."
    if dataset.kind == "training" and _waits(db, dataset):
        state, problem = "moving", None
    if state == "moving" and pipeline is not None and pipeline.wanted != "on":
        state = "paused"  # it waits for someone to turn on its pipeline
    together = datasets.read_now(dataset) if dataset.kind == "table" else [version]
    together = [one for one in together if one is not None]
    rows = sum(one.rows for one in together) if together else None
    days = [day for one in together for day in one.detail.get("days") or []]
    names = ("bronze", "silver") if dataset.kind == "table" else (layer,)
    levels = {
        name: _brief(found) if (found := datasets.current(dataset, name)) else None
        for name in names
    }
    if levels.get("silver"):
        levels["silver"]["rows"] = rows
    return {
        "key": dataset.key,
        "name": dataset.name,
        "description": dataset.description,
        "kind": dataset.kind,
        "state": state,
        "problem": problem,
        "levels": levels,
        # Of every file, when each one only adds. A row that a later file corrects counts twice.
        "rows": rows,
        "days": [min(days), max(days)] if days else None,
        "outcome": dataset.rules.get("outcome"),
        "sources": _names(datasets.reads(pipeline.current.definition), everything)
        if pipeline and dataset.kind != "table"
        else [],
        "used_by": [
            {"key": other.key, "name": other.name}
            for other in everything.values()
            if other.kind != "table"
            and other.pipeline is not None
            and dataset.key in datasets.reads(other.pipeline.current.definition)
        ],
        "in_production": _in_production(db, dataset) if dataset.kind == "shared" else [],
        "pipeline": {"key": pipeline.key, "name": pipeline.name} if pipeline else None,
        "model": dataset.folder if dataset.kind == "training" else None,
        "created_by": dataset.created_by,
        "created_at": show.when(dataset.created_at),
    }


def _in_production(db: Session, dataset: Dataset) -> list[dict[str, Any]]:
    """The versions in use that read this table: without its features they stop."""
    live = (
        select(Training, Model.name, ModelVersion.version)
        .join(ModelVersion, ModelVersion.id == Training.version_id)
        .join(Model, Model.id == Training.model_id)
        .where(Model.project_id == dataset.project_id, ModelVersion.stage == "production")
        .order_by(Model.name)
    )
    return [
        {"model": name, "version": version}
        for training, name, version in db.execute(live)
        if training.learned_from["features"]["key"] == dataset.key
    ]


def _waits(db: Session, dataset: Dataset) -> bool:
    """Whether it will be prepared as soon as its table of gold ends."""
    asked = select(WaitingTrainingSet.model_id).join(Model, Model.id == WaitingTrainingSet.model_id)
    mine = asked.where(Model.project_id == dataset.project_id, Model.key == dataset.folder)
    return db.scalar(mine.limit(1)) is not None


def _names(keys: list[str], everything: dict[str, Dataset]) -> list[dict[str, str]]:
    return [{"key": k, "name": everything[k].name if k in everything else k} for k in keys]


def _brief(version: DatasetVersion) -> dict[str, Any]:
    quarantine = version.detail.get("quarantine") or {}
    return {
        "number": version.number,
        "rows": version.rows,
        "bad_rows": quarantine.get("rows"),
        "at": show.when(version.created_at),
    }


def detail(db: Session, dataset: Dataset, everything: dict[str, Dataset]) -> dict[str, Any]:
    found = out(db, dataset, everything)
    newest = {
        level: version.id
        for level in found["levels"]
        if (version := datasets.current(dataset, level))
    }
    step = dataset.pipeline.current.definition["steps"][0] if dataset.pipeline else None
    return found | {
        "rules": dataset.rules if dataset.kind == "table" else None,
        "settings": {k: v for k, v in step["config"].items() if k != "versions"}
        if step and dataset.kind != "table"
        else None,
        "versions": [
            _version(version, everything, newest.get(version.layer) == version.id)
            for version in sorted(
                dataset.versions, key=lambda v: (v.number, v.layer == "silver"), reverse=True
            )
        ],
    }


def _version(
    version: DatasetVersion, everything: dict[str, Dataset], is_current: bool
) -> dict[str, Any]:
    run = version.run
    good = {v.number for v in version.dataset.versions if v.layer == "silver"}
    state = "ready"
    if version.layer == "bronze" and version.number not in good:
        state = "moving" if run is not None and run.state in sync.MOVING else "stopped"
    return {
        "layer": version.layer,
        "number": version.number,
        "is_current": is_current,
        "state": state,
        "problem": _problem_of(version) if state == "stopped" else None,
        "address": version.address,
        "fingerprint": version.fingerprint,
        "bytes": version.size_bytes,
        "rows": version.rows,
        "columns": version.columns,
        "sources": [
            {
                "key": source["table"],
                "name": everything[source["table"]].name
                if source["table"] in everything
                else source["table"],
                "layer": source["layer"],
                "number": source["version"],
            }
            for source in version.sources
        ],
        "same_rules": version.rules is None
        or Rules(**version.rules) == Rules(**version.dataset.rules),
        "detail": {k: v for k, v in version.detail.items() if k != "definition"},
        "run": {"pipeline": run.pipeline.key, "number": run.number, "state": run.state}
        if run
        else None,
        "created_by": version.created_by,
        "created_at": show.when(version.created_at),
    }

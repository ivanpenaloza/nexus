"""Trying the files of a model: each training keeps exactly the files and records it used."""

from __future__ import annotations

import gzip
import io
import logging
import re
import shutil
import tarfile
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from nexus_blocks import files as storage
from nexus_blocks import lake
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nexus_api import audit
from nexus_api.clock import aware, now
from nexus_api.config import get_settings
from nexus_api.deps import fail
from nexus_api.making import checks, told, training_sets, versions, workspace
from nexus_api.making.jobs import ENDED, Job, JobRunner, Progress, get_runner
from nexus_api.making.recipe import IN_WORDS, Recipe, WrongRecipe
from nexus_api.models import Model, ModelVersion, Project, Training
from nexus_api.pipelines.show import when
from nexus_api.training import Run, RunSource, SourceUnavailable

log = logging.getLogger(__name__)

MOVING = ("waiting", "checking", "training")
LARGEST_MODEL = 100 * 1024 * 1024  # the runner says it first, in words for people
BROKEN = "The training stopped because of a problem in Nexus. Try it again."
HIDDEN = "The code failed. An editor of the project can see why."
NEXUS = "Nexus"  # who goes on with a training that was lost
MOST_TIMES = 3
LOST = "The place where the code runs stopped {} times while it trained. Try it again."
LONG_HOURS = 168  # where nobody said how long the work can take
NOT_LEARNED = ("customers", "features", "trained_on", "objective", "eval_metric", "nthread", "seed")


# Starting and stopping ---------------------------------------------------------------


def start(
    db: Session,
    project: Project,
    model: Model,
    by: str,
    source: RunSource | None,
    *,
    long: bool = False,
) -> Training:
    if long and not offers_long():
        said = "This Nexus has no machine for long trainings. Train it as the others."
        raise fail(409, "no-long-place", said)
    space = workspace.of(db, model, lock=True)
    if space is None:
        raise fail(404, "not-found", "This model has no files yet.")
    db.refresh(space, ["files"])
    files = workspace.texts(space)
    going = select(Training.id).where(Training.model_id == model.id, Training.state.in_(MOVING))
    if db.scalar(going.limit(1)) is not None:
        raise fail(409, "already-training", "This model is already training. Wait, or stop it.")
    try:
        recipe, version, libraries = workspace.ready(db, model, files)
        training_sets.opened(version)
    except (WrongRecipe, training_sets.NotUsable) as no:
        raise fail(409, "not-ready", str(no)) from no
    training = Training(
        model=model,
        number=_next_number(db, project, model, source),
        code=uuid4().hex,
        recipe=recipe.model_dump(),
        files=files,
        folders=workspace.folders_of(space),
        archive=_archive(project, files),
        training_set=version,
        learned_from=training_sets.used(db, version),
        checks=checks.of_files(files, libraries),
        is_long=long,
        created_by=by,
        created_at=now(),
    )
    if wrong := next((one for one in training.checks if one["state"] == "failed"), None):
        training.state, training.problem = "failed", wrong["why"]
        training.finished_at = now()
    db.add(training)
    audit.record(
        db,
        by,
        "training.started",
        project=project,
        target=f"{model.key}, run {training.number}",
        code=Path(training.archive).name.split(".")[0],
        training_set=version.number,
        **({"long": True} if long else {}),
    )
    db.flush()
    return training


def offers_long() -> bool:
    runner = get_runner()
    return runner is not None and runner.has_long()


def _next_number(db: Session, project: Project, model: Model, source: RunSource | None) -> int:
    """After those of the editor, and after the runs that MLflow has with a number."""
    last = db.scalar(select(func.max(Training.number)).where(Training.model_id == model.id)) or 0
    try:
        names = [run.name for run in source.runs(project.key, model.key)] if source else []
    except SourceUnavailable:
        names = []
    numbers = [int(found[1]) for name in names if (found := re.fullmatch(r"Run (\d{1,6})", name))]
    return max([last, *numbers]) + 1


def _archive(project: Project, files: dict[str, str]) -> str:
    """The same files always make the same archive, so it is written once."""
    content = io.BytesIO()
    with gzip.GzipFile(fileobj=content, mode="wb", mtime=0) as packed:
        with tarfile.open(fileobj=packed, mode="w", format=tarfile.PAX_FORMAT) as archive:
            for path, text in sorted(files.items()):
                about = tarfile.TarInfo(path)
                about.size = len(text.encode())
                archive.addfile(about, io.BytesIO(text.encode()))
    key = lake.code_file(project.key, lake.sha256(content.getvalue())[:40])
    place = storage.root() / key
    if not place.exists():
        place.parent.mkdir(parents=True, exist_ok=True)
        draft = place.with_name(f".{place.name}.{uuid4().hex}")
        draft.write_bytes(content.getvalue())
        draft.replace(place)
    return key


def stop(db: Session, project: Project, model: Model, training: Training, by: str) -> None:
    if training.state not in MOVING:
        raise fail(409, "already-ended", "This training has already ended.")
    if runner := get_runner():
        runner.stop(job_of(training))
    _take(training, live(training))
    training.state, training.finished_at = "stopped", now()
    training.problem = "Someone stopped it."
    target = f"{model.key}, run {training.number}"
    audit.record(db, by, "training.stopped", project=project, target=target)


def find(db: Session, model: Model, key: str, *, lock: bool = False) -> Training:
    asked = select(Training).where(Training.model_id == model.id)
    asked = asked.where(Training.number == (int(key) if re.fullmatch(r"\d{1,9}", key) else -1))
    if lock:
        asked = asked.with_for_update().execution_options(populate_existing=True)
    found = db.scalar(asked)
    if found is None:
        raise fail(404, "not-found", "This model has no such training.")
    return found


# While it runs ---------------------------------------------------------------


def job_of(training: Training) -> str:
    return f"train-{training.code}"


def live(training: Training) -> Progress | None:
    """What the runner knows now of a training that has not ended."""
    runner = get_runner()
    return runner.progress(job_of(training)) if runner and training.state in MOVING else None


def _take(training: Training, progress: Progress | None) -> None:
    if progress is None:
        return
    heard = told.read(progress.events)
    training.checks = checks.with_told(training.checks, heard.checks)
    training.points, training.log = heard.points, progress.log


def _phase(training: Training, progress: Progress) -> str:
    if progress.state == "waiting":
        return "waiting"
    heard = told.read(progress.events).checks
    are_ready = all(heard.get(name, {}).get("state") == "passed" for name in told.OF_THE_RUNNER)
    return "training" if are_ready else "checking"


def advance(db: Session, runner: JobRunner, training: Training) -> None:
    """One look at a training that has not ended."""
    job = job_of(training)
    progress = runner.progress(job)
    if progress is None:
        if training.state != "waiting":
            _end(training, "failed", "The place where the code runs lost this training. Try again.")
            return
        runner.start(_job(training))
        return
    if progress.saved_at and progress.saved_at != _saved_at(training):
        training.saved_at = progress.saved_at
    if progress.was_lost:
        _go_on(db, runner, training, progress)
        return
    if progress.state not in ENDED:
        training.state = _phase(training, progress)
        if training.state != "waiting" and training.started_at is None:
            training.started_at = now()
        return
    _take(training, progress)
    training.started_at = training.started_at or now()
    if progress.state == "finished":
        training.results = told.read(progress.events).results
        training.model_file = keep_model(training, runner.left(job))
    _end(training, progress.state, progress.problem)


def _go_on(db: Session, runner: JobRunner, training: Training, progress: Progress) -> None:
    """The place where it ran stopped, and the code was not to blame: it goes on from what it had
    saved, without anybody asking for it."""
    if training.resumed >= MOST_TIMES:
        _take(training, progress)
        _end(training, "failed", LOST.format(training.resumed + 1))
        return
    runner.again(job_of(training))
    training.resumed += 1
    training.state = "waiting"
    model = training.model
    audit.record(
        db,
        NEXUS,
        "training.resumed",
        project=db.get(Project, model.project_id),
        target=f"{model.key}, run {training.number}",
        times=training.resumed,
        saved_at=when(progress.saved_at),
    )


def _saved_at(training: Training) -> datetime | None:
    return aware(training.saved_at) if training.saved_at else None


def _end(training: Training, state: str, problem: str | None = None) -> None:
    training.state, training.problem, training.finished_at = state, problem, now()
    # What had not passed when it ended never will.
    training.checks = [
        one | {"state": "waiting"} if one["state"] == "running" else one for one in training.checks
    ]


def broke(training: Training) -> None:
    _end(training, "failed", BROKEN)


def _job(training: Training) -> Job:
    recipe, version = recipe_of(training), training.training_set
    if version is None:
        raise training_sets.NotUsable("The training set is no longer there.")
    made = training_sets.opened(version)

    def writes(split: str):
        source = made.file(lake.split_file(split))
        return lambda target: training_sets.write(source, target, made, with_answers=True)

    return Job(
        id=job_of(training),
        kind="train",
        files=training.files,
        train=recipe.train,
        predict=recipe.predict,
        settings=recipe.settings,
        tables={split: writes(split) for split in ("train", "validation")},
        most_hours=get_settings().longest_work_hours or (LONG_HOURS if training.is_long else 0),
        place="long" if training.is_long else "short",
    )


def keep_model(training: Training, left: Path | None) -> str:
    if left is None or left.stat().st_size > LARGEST_MODEL:
        raise ValueError("the training left no model, or one that is too large")
    project = training.model.project_id
    folder = lake.trained_folder(_key_of(training, project), training.model.key, training.code)
    place = storage.root() / folder / left.name
    place.parent.mkdir(parents=True, exist_ok=True)
    draft = place.with_name(f".{place.name}.{uuid4().hex}")
    shutil.copyfile(left, draft)
    storage.on_disk(draft)
    draft.replace(place)
    return f"{folder}/{place.name}"


def _key_of(training: Training, project_id: int) -> str:
    return Session.object_session(training).get(Project, project_id).key


def recipe_of(training: Training) -> Recipe:
    return Recipe.model_validate(training.recipe)


# As people see them ---------------------------------------------------------------


def _seconds(training: Training) -> float | None:
    if training.started_at is None:
        return None
    end = aware(training.finished_at) if training.finished_at else now()
    return round((end - aware(training.started_at)).total_seconds(), 1)


def out(training: Training, *, can_edit: bool, progress: Progress | None = None) -> dict[str, Any]:
    """``progress``: what the runner knows now, to say what a training waits for."""
    recipe = recipe_of(training)
    problem = training.problem
    if problem and training.state == "failed" and not can_edit:
        problem = HIDDEN  # what a program says when it fails can have a value of a record
    return {
        "key": str(training.number),
        "name": f"Run {training.number}",
        "source": "editor",
        "state": training.state,
        "kind": IN_WORDS[recipe.kind],
        "what": recipe.what,
        "run_id": training.run_id,
        "started_at": when(training.started_at or training.created_at),
        "seconds": _seconds(training),
        "by": training.created_by,
        "settings": {name: _setting(value) for name, value in recipe.settings.items()},
        "validation": training.results.get("validation", {}),
        "training": training.results.get("train", {}),
        "version": training.version.version if training.version else None,
        "problem": problem,
        "no_version": versions.why_not(training),
        "long": training.is_long,
        "saved_at": when(progress.saved_at if progress else None) or when(training.saved_at),
        "resumed": training.resumed,
        "waits_for": progress.waits_for if progress and training.state == "waiting" else None,
    }


def _setting(value: Any) -> float | str:
    if isinstance(value, list):
        return " and ".join(map(str, value))
    return value if isinstance(value, int | float) and not isinstance(value, bool) else str(value)


def detail(training: Training, *, can_edit: bool) -> dict[str, Any]:
    recipe, progress = recipe_of(training), live(training)
    found, points, text = training.checks, training.points, training.log
    state = training.state
    if progress is not None:
        heard = told.read(progress.events)
        found, points = checks.with_told(found, heard.checks), heard.points
        text = progress.log
        # When it has just ended, the loop is about to write it down.
        state = _phase(training, progress) if progress.state not in ENDED else state
    if not can_edit:
        found = [one | {"why": HIDDEN if one["why"] else None} for one in found]
    best = training.results.get("best_step")
    return out(training, can_edit=can_edit, progress=progress) | {
        "state": state,
        "checks": found,
        "log": text.splitlines() if can_edit else [],
        "points": points,
        "unit": recipe.unit,
        "most_steps": recipe.most_steps,
        "best_step": best if best is not None else _best(points),
        "training_set": training.learned_from,
        "making": versions.making_out(training, can_edit=can_edit),
    }


def _best(points: list[dict[str, Any]]) -> int | None:
    return min(points, key=lambda p: p["val_logloss"])["step"] if points else None


def of_model(
    db: Session, project: Project, model: Model, source: RunSource | None, *, can_edit: bool
) -> dict[str, Any]:
    """Those of the editor and those that something else recorded, the newest first."""
    mine = db.scalars(select(Training).where(Training.model_id == model.id)).all()
    known = {training.run_id for training in mine}
    others, answers = [], source is not None
    try:
        others = source.runs(project.key, model.key) if source else []
    except SourceUnavailable:
        answers = False
    made = {version.training_run: version for version in model.versions if version.training_run}
    rows = [
        # Only one that waits has something to say that is not in the database yet.
        out(one, can_edit=can_edit, progress=live(one) if one.state == "waiting" else None)
        for one in mine
    ]
    rows += [_recorded(run, made.get(run.id)) for run in others if run.id not in known]
    rows.sort(key=lambda row: row["started_at"] or "", reverse=True)
    return {
        "trainings": rows,
        "settings": _worth_a_column(rows),
        "record_answers": answers,
        "long": {"offered": offers_long()},
    }


def _recorded(run: Run, version: ModelVersion | None) -> dict[str, Any]:
    """A training that Nexus did not run: only what it wrote down is known."""
    settings = {k: v for k, v in run.settings.items() if k not in NOT_LEARNED}
    depth = settings.get("max_depth")
    is_trees = depth is not None
    return {
        "key": run.id,
        "name": run.name,
        "source": "record",
        "state": "finished",
        "kind": IN_WORDS["trees"] if is_trees else "Other",
        "what": f"Trees, depth {depth:g}" if isinstance(depth, float) else "Trained outside",
        "run_id": run.id,
        "started_at": when(run.started_at),
        "seconds": run.seconds,
        "by": None,
        "settings": settings,
        "validation": {k: run.measures[f"val_{k}"] for k in _TWO if f"val_{k}" in run.measures},
        "training": {k: run.measures[f"train_{k}"] for k in _TWO if f"train_{k}" in run.measures},
        "version": version.version if version else None,
        "problem": None,
        "no_version": None
        if version
        else "It was not trained in the editor, so Nexus does not have its code.",
        "long": False,
        "saved_at": None,
        "resumed": 0,
        "waits_for": None,
    }


_TWO = ("auc", "logloss")


def _worth_a_column(rows: list[dict[str, Any]]) -> list[str]:
    names = list(dict.fromkeys(name for row in rows for name in row["settings"]))
    return [name for name in names if len({row["settings"].get(name) for row in rows}) > 1]


def recorded_detail(
    project: Project, model: Model, source: RunSource | None, key: str
) -> dict[str, Any]:
    """The curve of a training that something else recorded."""
    try:
        run = next((r for r in source.runs(project.key, model.key) if r.id == key), None)
        curves = source.curves(project.key, model.key, key) if run else None
    except (AttributeError, SourceUnavailable) as gone:
        said = "The record of training runs did not answer. Try again soon."
        raise fail(503, "training-unavailable", said) from gone
    if run is None or curves is None:
        raise fail(404, "not-found", "This model has no such training.")
    version = next((v for v in model.versions if v.training_run == key), None)
    lines = {curve.name: dict(zip(curve.steps, curve.values, strict=True)) for curve in curves}
    steps = sorted(set.intersection(*(set(lines.get(n, {})) for n in told.MEASURES)))
    points = [{"step": step} | {n: lines[n][step] for n in told.MEASURES} for step in steps]
    return _recorded(run, version) | {
        "checks": [],
        "log": [],
        "points": points,
        "unit": "Round",
        "most_steps": None,
        "best_step": _best(points),
        "training_set": None,
        "making": None,
    }

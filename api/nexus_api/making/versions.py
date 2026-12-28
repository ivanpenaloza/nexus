"""Making a version from a training: Nexus scores the test records and measures the KPIs itself.

The code gives one probability for each record of the test, without the answers. Everything else,
the KPIs, the limits and the version, happens here, where that code never runs.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path
from typing import Any
from uuid import uuid4

import numpy as np
import pandas as pd
from nexus_blocks import files as storage_files
from nexus_blocks import lake
from nexus_kpi import evaluate
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api import audit, storage
from nexus_api.clock import now
from nexus_api.deps import fail
from nexus_api.making import recipe as recipes
from nexus_api.making import training_sets
from nexus_api.making.jobs import ENDED, Job, JobRunner, get_runner
from nexus_api.making.recipe import Recipe
from nexus_api.models import Evaluation, Model, ModelVersion, Project, Training, Upload
from nexus_api.pipelines.collect import adopt_version, is_used

STEPS = (
    "Open the model",
    "Score the test records",
    "Measure the KPIs",
    "Check the limits",
    "Save the version",
)
OPEN, SCORE, MEASURE, LIMITS, SAVE = range(len(STEPS))
HEADLINE = ("auc", "ks", "gini", "top_decile_lift")
SCORE_COLUMN = "score"
MOST_SEGMENTS, MOST_VALUES = 6, 12
FEWEST_IN_A_MONTH = 100
BROKEN = "It stopped because of a problem in Nexus. Try it again."


def why_not(training: Training) -> str | None:
    if training.version_id is not None:
        return "It already made a version."
    if training.state != "finished" or training.model_file is None:
        return "Only a training that finished can make a version."
    if training.training_set is None:
        return "The training set that it learned from is no longer there."
    return None


def start(db: Session, project: Project, model: Model, training: Training, notes: str, by: str):
    if no := why_not(training):
        raise fail(409, "no-version", no)
    if (training.making or {}).get("state") == "running":
        raise fail(409, "already-making", "Its version is already being made.")
    runner = get_runner()
    if runner is None or runner.libraries() is None:
        message = "The place where the code runs is not on. Try again in a moment."
        raise fail(409, "not-ready", message)
    training.making = {
        "state": "running",
        "at": OPEN,
        "job": f"test-{uuid4().hex}",
        "notes": notes.strip(),
        "by": by,
    }
    target = f"{model.key}, run {training.number}"
    audit.record(db, by, "version.asked", project=project, target=target)


def job_of(training: Training) -> str:
    return training.making["job"]


def _job(training: Training) -> Job:
    recipe = Recipe.model_validate(training.recipe)
    made = training_sets.opened(training.training_set)
    source = made.file(lake.split_file("test"))
    return scoring_job(
        job_of(training),
        training,
        recipe,
        lambda target: training_sets.write(source, target, made, with_answers=False),
    )


def scoring_job(id: str, training: Training, recipe: Recipe, write) -> Job:
    return Job(
        id=id,
        kind="score",
        files=training.files,
        train=recipe.train,
        predict=recipe.predict,
        settings=recipe.settings,
        tables={"records": write},
        model=storage_files.root() / training.model_file,
    )


def scores_in(left: Path | None, rows: int) -> pd.Series:
    """The probabilities that a job left, looked at again: the job is code of people.

    They are only numbers, so their size says how many before anything is read."""
    if left is None or left.suffix != ".f64":
        raise ValueError("The code left no scores.")
    if left.stat().st_size != rows * 8:
        raise ValueError("The code did not give one result for each record.")
    scores = pd.Series(np.fromfile(left, dtype="<f8"))
    if not scores.between(0, 1).all():
        raise ValueError("The code gave results that are not probabilities.")
    return scores.round(6)


def advance(db: Session, runner: JobRunner, training: Training) -> None:
    progress = runner.progress(job_of(training))
    if progress is None:
        if training.making["at"] > OPEN:
            _say(training, state="failed", problem=BROKEN)
            return
        runner.start(_job(training))
    elif progress.state not in ENDED:
        if progress.state == "running":
            _say(training, at=SCORE)
    elif progress.state != "finished":
        _say(training, at=SCORE, state="failed", problem=progress.problem or BROKEN)
    else:
        try:
            _measure(db, runner, training)
        except ValueError as wrong:
            _say(training, state="failed", problem=str(wrong))


def _say(training: Training, **what: Any) -> None:
    training.making = training.making | what


def broke(training: Training) -> None:
    _say(training, state="failed", problem=BROKEN)


# Measuring ---------------------------------------------------------------


def _measure(db: Session, runner: JobRunner, training: Training) -> None:
    recipe, made = (
        Recipe.model_validate(training.recipe),
        training_sets.opened(training.training_set),
    )
    id, day, answer = training_sets.names(made)
    _say(training, at=SCORE)
    known = pd.read_parquet(made.file(lake.split_file("test"))).drop(columns=id)
    if SCORE_COLUMN in known.columns:
        known = known.rename(columns={SCORE_COLUMN: f"{SCORE_COLUMN}_before"})
    known[SCORE_COLUMN] = scores_in(runner.left(job_of(training)), len(known)).to_numpy()
    known[answer] = known[answer].astype(int)
    model = training.model
    about = {
        "columns": {"prediction": SCORE_COLUMN, "target": answer},
        "options": {"threshold": recipe.threshold},
        "segments": _segments(known, {day}),
        "checks": recipes.checks_of(recipe, model.model_type),
    }
    _say(training, at=MEASURE)
    report = evaluate(known, model.model_type, **about)
    results = results_out(report)
    _say(training, at=LIMITS, results=results, months=_months(known, day, answer, model))
    if missed := [one for one in results if one["passed"] is False]:
        first = missed[0]
        value = in_words(first["value"], first["unit"])
        problem = f"{first['label']} is {value}, and nexus.yaml asks for {first['limit']}."
        _say(training, state="failed", problem=problem + " No version was made.")
        return
    _save(db, training, known, report, about, made)


def _segments(known: pd.DataFrame, without: set[str]) -> list[str]:
    """The columns with a few words, as the state or the kind of card."""
    texts = [
        name
        for name in known.columns
        if name not in without
        and pd.api.types.is_string_dtype(known[name])
        and 1 < known[name].nunique() <= MOST_VALUES
    ]
    return texts[:MOST_SEGMENTS]


def _months(known: pd.DataFrame, day: str, answer: str, model: Model) -> list[dict[str, Any]]:
    """The AUC of each month of the test, when it has enough records of both kinds."""
    found = []
    for month, part in known.groupby(pd.to_datetime(known[day]).dt.strftime("%Y-%m")):
        if len(part) < FEWEST_IN_A_MONTH or part[answer].nunique() < 2:
            continue
        columns = {"prediction": SCORE_COLUMN, "target": answer}
        values = {k["name"]: k["value"] for k in evaluate(part, model.model_type, columns)["kpis"]}
        if values.get("auc") is not None:
            found.append({"month": month, "auc": values["auc"], "rows": len(part)})
    return found


def in_words(value: float | None, unit: str) -> str:
    if value is None:
        return "not known"
    return f"{value:.1%}" if unit == "ratio" else f"{value:g}" + ("%" if unit == "percent" else "")


def results_out(report: dict[str, Any]) -> list[dict[str, Any]]:
    """The KPIs that matter most and those with a limit. See MeasuredKpi in the portal."""
    limits = {check["kpi"]: check for check in report["checks"]}
    found = []
    for kpi in report["kpis"]:
        check = limits.get(kpi["name"])
        if check is None and kpi["name"] not in HEADLINE:
            continue
        side = "at least" if check and check["operator"].startswith(">") else "at most"
        found.append(
            {
                "name": kpi["name"],
                "label": kpi["label"],
                "value": kpi["value"],
                "unit": kpi["unit"],
                "limit": f"{side} {in_words(check['threshold'], kpi['unit'])}" if check else None,
                "passed": check["passed"] if check else None,
            }
        )
    order = {name: at for at, name in enumerate(HEADLINE)}
    return sorted(found, key=lambda one: order.get(one["name"], len(order)))


# Saving ---------------------------------------------------------------


def _save(db: Session, training: Training, known, report, about, made: lake.Version) -> None:
    _say(training, at=SAVE)
    model, by = training.model, training.making["by"]
    # Two trainings of a model can end at once: the second one takes the next number.
    db.execute(select(Model.id).where(Model.id == model.id).with_for_update())
    db.refresh(model, ["versions"])
    notes = training.making["notes"] or f"{_what(training)}. Made in the editor, from run "
    if not training.making["notes"]:
        notes += f"{training.number}."
    version = adopt_version(
        db, model, number=_next(db, model), run_id=training.run_id, by=by, notes=notes
    )
    training.version = version
    evaluation = _evaluation(db, training, version, known, report, about, made)
    _say(training, state="done", evaluation=evaluation.id)


def _what(training: Training) -> str:
    return Recipe.model_validate(training.recipe).what


def _next(db: Session, model: Model) -> int:
    """Version 1 is born with the model: the first one that is made fills it in."""
    first = next((version for version in model.versions if version.version == 1), None)
    if len(model.versions) == 1 and first and not is_used(db, first):
        if not first.training_run and not first.notes:
            return 1
    return max((version.version for version in model.versions), default=0) + 1


def _evaluation(
    db: Session, training: Training, version: ModelVersion, known, report, about, made
) -> Evaluation:
    """The same as one from an uploaded file, so every other screen can use it."""
    model, by, used = training.model, training.making["by"], training.learned_from
    project = db.get(Project, model.project_id)
    stored_as = f"{project.key}/{uuid4().hex}.parquet"
    place = storage.folder() / stored_as
    place.parent.mkdir(parents=True, exist_ok=True)
    known.to_parquet(place, index=False)
    upload = Upload(
        project_id=project.id,
        # The same name for the same records: only then can two versions be compared.
        filename=f"{used['table']}-v{used['number']:04d}-test.parquet"[:255],
        stored_as=stored_as,
        size_bytes=place.stat().st_size,
        rows=len(known),
        columns=storage.describe(known),
        created_by=by,
    )
    first, last = used["days"]["test"]
    evaluation = Evaluation(
        project_id=project.id,
        model=model,
        model_version=version,
        upload=upload,
        name=f"Version {version.version} on test records"[:120],
        status="succeeded",
        **about,
        data_from=date.fromisoformat(first),
        data_to=date.fromisoformat(last),
        report=report,
        created_by=by,
        finished_at=now(),
    )
    db.add(evaluation)
    db.flush()
    audit.record(
        db,
        by,
        "evaluation.succeeded",
        project=project,
        target=evaluation.name,
        evaluation_id=evaluation.id,
    )
    return evaluation


# As people see it ---------------------------------------------------------------


def making_out(training: Training, *, can_edit: bool) -> dict[str, Any] | None:
    making = training.making
    if making is None:
        return None

    def state(at: int) -> str:
        if making["state"] == "done" or at < making["at"]:
            return "done"
        return making["state"] if at == making["at"] else "waiting"

    problem = making.get("problem")
    if problem and not can_edit and making["at"] <= SCORE:
        problem = "It could not be made. An editor of the project can see why."
    return {
        "state": making["state"],
        "steps": [{"name": name, "state": state(at)} for at, name in enumerate(STEPS)],
        "results": making.get("results", []),
        "version": training.version.version if training.version else None,
        "evaluation": making.get("evaluation"),
        "problem": problem,
    }

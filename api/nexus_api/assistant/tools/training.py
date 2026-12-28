"""The training runs of a model, from whatever tool records them."""

from __future__ import annotations

from collections import Counter
from typing import Any
from zoneinfo import ZoneInfo

from pydantic import Field
from sqlalchemy import select

from nexus_api.assistant.tools import InProject, Work, tool
from nexus_api.assistant.tools.measures import number
from nexus_api.config import get_settings
from nexus_api.deps import fail
from nexus_api.making import scoring, trainings, workspace
from nexus_api.models import Training
from nexus_api.routers.runs import list_runs, run_curves
from nexus_api.training import get_source

MOST_DAYS = 60
MOST_TRAININGS = 12


class Runs(InProject):
    model: str | None = Field(
        None, description="Key of the model. Leave it out if you do not know it: never guess it"
    )
    version: int | None = Field(None, description="Only the run that made this version")
    sort_by: str | None = Field(None, description="Name of a KPI; empty for the newest first")
    count: int = Field(10, ge=1, le=30)


@tool(
    "training",
    """The training runs of a model: their settings, their KPIs on each file of test records, and
    the version each one made.""",
    "Reading the training runs of {project}",
)
def training_runs(work: Work, asked: Runs) -> Any:
    project = work.project(asked.project)
    found = list_runs(work.model(project, asked.model).key, project, work.db, get_source())
    if not found["connected"]:
        return {"problem": "This installation does not record training runs."}
    kpis = {k["name"]: k for k in found["kpis"]}
    if asked.sort_by and asked.sort_by not in kpis:
        raise fail(422, "no-such-kpi", f"There is no such KPI. There are: {', '.join(kpis)}.")
    runs = found["runs"]
    made = [{"version": r["version"], "run": r["id"]} for r in runs if r["version"] is not None]
    if asked.version is not None:
        runs = [r for r in runs if r["version"] == asked.version]
    files = {file for run in runs for file in run["results"]}
    most = max(files, key=lambda f: sum(f in run["results"] for run in runs), default=None)
    if asked.sort_by:
        # Only runs measured on the same file can be put in order.
        runs = [r for r in runs if asked.sort_by in r["results"].get(most, {})]
        up = kpis[asked.sort_by]["higher_is_better"]
        runs = sorted(runs, key=lambda r: r["results"][most][asked.sort_by], reverse=up)
    days = Counter(
        r["started_at"].astimezone(ZoneInfo(get_settings().timezone)).date().isoformat()
        for r in found["runs"]
        if r["started_at"]
    )
    return {
        "total": len(found["runs"]),
        "shown_here": min(len(runs), asked.count),
        "runs_that_made_a_version": made,
        "runs_each_day": dict(sorted(days.items())[-MOST_DAYS:]),
        "sorted_on_the_test_file": most if asked.sort_by else None,
        "runs": [
            {
                "run": run["id"],
                "name": run["name"],
                "version": run["version"],
                "started_at": run["started_at"],
                "settings": run["settings"],
                "kpis_by_test_file": {
                    file: {name: number(v) for name, v in values.items()}
                    for file, values in run["results"].items()
                    if file == most or not asked.sort_by
                },
            }
            for run in runs[: asked.count]
        ],
    }


class OneRun(InProject):
    model: str
    run: str = Field(description="The id that training_runs gave")


@tool(
    "training",
    """How each measure moved while a run was training: its first, best and last value. A name
    that starts with val_ is about validation records, the others about training records.""",
    "Reading how {model} was trained",
)
def training_curves(work: Work, asked: OneRun) -> Any:
    project = work.project(asked.project)
    curves = run_curves(asked.run, asked.model, project, work.db, get_source())
    return [
        {
            "measure": curve.name,
            "steps": curve.steps[-1],
            "first": number(curve.values[0]),
            "lowest": number(min(curve.values)),
            "lowest_at": curve.steps[curve.values.index(min(curve.values))],
            "highest": number(max(curve.values)),
            "highest_at": curve.steps[curve.values.index(max(curve.values))],
            "last": number(curve.values[-1]),
        }
        for curve in curves
        if curve.values
    ]


class OneModel(InProject):
    model: str | None = Field(
        None, description="Key of the model. Leave it out if you do not know it: never guess it"
    )


@tool(
    "training",
    """How a model is being made in the editor of Nexus: its files, its trainings with their KPIs
    on validation data, the version each one made, and the last times that the customers were
    scored. Why a training failed is only on its screen.""",
    "Reading how the model of {project} is made",
)
def model_in_the_making(work: Work, asked: OneModel) -> Any:
    model = work.model(work.project(asked.project), asked.model)
    space = workspace.of(work.db, model)
    made = work.db.scalars(
        select(Training).where(Training.model_id == model.id).order_by(Training.number.desc())
    ).all()
    live = next((v.version for v in model.versions if v.stage == "production"), None)
    return {
        "model": model.key,
        "files": [file.path for file in space.files] if space else "There are no files yet",
        "trainings_in_the_editor": len(made),
        "newest_trainings": [_training(training) for training in made[:MOST_TRAININGS]],
        "version_in_production": live,
        "last_times_customers_were_scored": [
            {
                "version": one.version.version,
                "state": one.state,
                "customers": one.rows,
                "as_they_were_on": one.day,
                "average_score": number(one.average),
                "at": one.created_at,
            }
            for one in scoring.of_model(work.db, model, 3)
        ],
    }


def _training(training: Training) -> dict[str, Any]:
    """Never what the code said: it can have a value of a record."""
    about = trainings.out(training, can_edit=False)
    return {
        "name": about["name"],
        "state": about["state"],
        "kind": about["what"],
        "settings": about["settings"],
        "kpis_on_validation_data": {k: number(v) for k, v in about["validation"].items()},
        "started_at": about["started_at"],
        "seconds": about["seconds"],
        "made_version": about["version"],
        "by": about["by"],
    }

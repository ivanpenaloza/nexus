"""The whole process of a project in numbers, for the map. See ``System`` in the portal."""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nexus_api import tables
from nexus_api.making import scoring, training_sets
from nexus_api.making.trainings import MOVING
from nexus_api.models import Evaluation, Model, Project, Training
from nexus_api.pipelines import datasets
from nexus_api.pipelines.show import when


def out(db: Session, project: Project) -> dict[str, Any]:
    found = datasets.tables_of(db, project.id)
    files = [d for d in found.values() if d.kind == "table"]
    states = [tables.out(db, dataset, found)["state"] for dataset in files]
    arrived = [
        version.created_at
        for dataset in files
        for version in dataset.versions
        if version.layer == "bronze"
    ]
    models = db.scalars(
        select(Model).where(Model.project_id == project.id).order_by(Model.name)
    ).all()
    return {
        "data": {
            "tables": len(files),
            "ready": states.count("ready"),
            "stopped": states.count("stopped"),
            "newest_file": when(max(arrived)) if arrived else None,
        },
        "features": {"tables": [_features(d) for d in found.values() if d.kind == "shared"]},
        "models": [_model(db, model) for model in models],
    }


def _features(dataset) -> dict[str, Any]:
    version = datasets.current(dataset)
    columns = len(version.columns) if version else 0
    return {
        "key": dataset.key,
        "name": dataset.name,
        "version": version.number if version else None,
        "features": max(columns - 2, 0),  # without the customer and the day
    }


def _model(db: Session, model: Model) -> dict[str, Any]:
    def count(what, *where) -> int:
        return db.scalar(select(func.count()).select_from(what).where(*where))

    learns = training_sets.version_of(db, model, None)
    live = next((v for v in model.versions if v.stage == "production"), None)
    last = scoring.of_model(db, model, 1)
    mine = Training.model_id == model.id
    return {
        "key": model.key,
        "name": model.name,
        "trainings": count(Training, mine),
        "running": count(Training, mine, Training.state.in_(MOVING)),
        "versions": len(model.versions),
        "training_set": {"table": learns.dataset.key, "number": learns.number} if learns else None,
        "live": live.version if live else None,
        "last_scoring": scoring.out(last[0]) if last else None,
        "evaluations": count(
            Evaluation, Evaluation.model_id == model.id, Evaluation.status == "succeeded"
        ),
    }

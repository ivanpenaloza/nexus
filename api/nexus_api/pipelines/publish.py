"""From a pipeline in Nexus to the plan that the engine is given."""

from __future__ import annotations

import re
import unicodedata
from typing import Any

from nexus_blocks import catalogue
from nexus_blocks.definition import edges, order, step_spec
from nexus_blocks.definition import problems as definition_problems
from nexus_blocks.registry import Block
from sqlalchemy import select
from sqlalchemy.orm import Session, object_session

from nexus_api.clock import aware, now
from nexus_api.config import get_settings
from nexus_api.models import Model, Pipeline, PipelineRun, PipelineVersion, Training
from nexus_api.pipelines.engine import Plan, PlannedBlock

RETRIES, RETRY_MINUTES = 2, 5
MOST_HOURS = 6
PAST = "-past"  # a copy without a schedule: past days never keep the daily run waiting


def most_hours() -> int:
    return max(MOST_HOURS, get_settings().longest_work_hours)


def most_minutes(block: Block) -> int:
    """How long one step can take before the engine ends it."""
    return max(block.timeout_minutes, get_settings().longest_work_hours * 60)


class NotPublished(ValueError):
    """The pipeline cannot run as it is; the text says why."""


def key_of(name: str) -> str:
    """The name of a pipeline or a table as it is written in an address."""
    plain = unicodedata.normalize("NFD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-")[:63].strip("-")


def add_version(
    db: Session,
    pipeline: Pipeline,
    definition: dict[str, Any],
    *,
    by: str,
    mode: str = "manual",
    model_version: int | None = None,
    schedule: str | None = None,
    finish_by: str | None = None,
    notes: str = "",
) -> PipelineVersion:
    """The next version of a pipeline. The one before starts no more runs."""
    wrong = definition_problems(definition)
    if wrong:
        titles = {step["id"]: step["title"] for step in definition["steps"]}
        first = wrong[0]
        where = f"{titles[first['step']]}: " if first["step"] in titles else ""
        raise NotPublished(where + first["message"])
    moment = now()
    for earlier in pipeline.versions:
        earlier.retired_at = earlier.retired_at or moment
    version = PipelineVersion(
        number=len(pipeline.versions) + 1,
        definition=definition,
        models=_model_files(pipeline.model, definition),
        mode=mode,
        model_version=model_version,
        schedule=schedule,
        timezone=get_settings().timezone,
        finish_by=finish_by,
        notes=notes,
        created_by=by,
    )
    pipeline.versions.append(version)
    db.flush()
    waiting = select(PipelineRun).where(
        PipelineRun.pipeline_id == pipeline.id,
        PipelineRun.state == "requested",
        PipelineRun.engine_run_id.is_(None),
        PipelineRun.version_id != version.id,
    )
    # Asked for, and surely not in the engine: the new version does it.
    for run in db.scalars(waiting.with_for_update().execution_options(populate_existing=True)):
        run.version = version
        run.engine_id = version.engine_id + (PAST if run.engine_id.endswith(PAST) else "")
    return version


def _model_files(model: Model | None, definition: dict[str, Any]) -> dict[str, Any]:
    """The training run of each version that a block scores with."""
    found = {}
    for step in definition["steps"]:
        number = step["config"].get("version")
        if not step["block"].startswith("score.") or number is None:
            continue
        made = next((v for v in (model.versions if model else []) if v.version == number), None)
        in_editor = select(Training.id).where(Training.version_id == made.id) if made else None
        if made and object_session(model).scalar(in_editor) is not None:
            message = f"Version {number} was made in the editor: Nexus scores with it by itself, "
            raise NotPublished(message + "in Production, without a pipeline.")
        if made is None or not made.training_run:
            raise NotPublished(f"Version {number} has no model file in MLflow.")
        found[str(number)] = {"run_id": made.training_run}
    return found


def about(version: PipelineVersion) -> dict[str, Any]:
    """What every block is told about the pipeline it belongs to."""
    pipeline = version.pipeline
    return {
        "project": pipeline.project.key,
        "key": pipeline.key,
        "name": pipeline.name,
        "version": version.number,
        "model": pipeline.model.key if pipeline.model else None,
        "model_type": pipeline.model.model_type if pipeline.model else None,
    }


def plan_of(version: PipelineVersion, *, past: bool = False) -> Plan:
    """What the engine is given. With ``past``, the copy that runs past days."""
    blocks, definition = catalogue(), version.definition
    steps = {step["id"]: step for step in definition["steps"]}

    def planned(name: str) -> PlannedBlock:
        block = blocks[steps[name]["block"]]
        spec = step_spec(definition, name, pipeline=about(version), models=version.models)
        return PlannedBlock(
            id=name,
            title=steps[name]["title"],
            places=block.places,
            timeout_minutes=most_minutes(block),
            retries=RETRIES,
            retry_minutes=RETRY_MINUTES,
            spec=spec,
        )

    return Plan(
        id=version.engine_id + (PAST if past else ""),
        title=version.pipeline.name + (", past days" if past else ""),
        description=f"Version {version.number}, published in Nexus by {version.created_by}",
        project=version.pipeline.project.key,
        mode=version.mode,
        schedule=None if past else version.schedule,
        timezone=version.timezone,
        starts=aware(version.starts_at),
        max_hours=most_hours(),
        blocks=tuple(planned(name) for name in order(definition)),
        order=tuple(edges(definition)),
    )

"""The tables of the medallion: what each run left, and which pipeline starts next.

Nexus starts the next one itself, in the same transaction in which it writes down what the last
one made. So a version is never known without its next run, nor the next run started twice.
"""

from __future__ import annotations

from typing import Any

from nexus_blocks import lake, templates
from nexus_blocks.tables import File, read_together
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api import audit
from nexus_api.clock import now
from nexus_api.models import (
    Dataset,
    DatasetVersion,
    Pipeline,
    PipelineRun,
    PipelineVersion,
    Project,
)
from nexus_api.pipelines import calendar, publish
from nexus_api.pipelines.runs import act, new_run

CLEAN, JOIN, TRAINING = "data.clean@1", "data.join@1", "data.training_set@1"
KIND_OF = {"silver": "table", "gold": "shared", "training": "training"}
LAYER_OF = {"table": "silver", "shared": "gold", "training": "training"}
STARTS = {CLEAN: "file", JOIN: "tables", TRAINING: "person"}
WHEN = {
    "file": "When a file is uploaded",
    "tables": "When one of its tables changes",
    "person": "When someone asks for it",
}
MOVING = ("requested", "queued", "running")
# What is copied from the manifest of a version, when it has it.
KEPT = ("filename", "arrived", "days", "parts", "gap", "unused", "found", "origins", "quarantine")

Definition = dict[str, Any]


# What a pipeline does with tables ---------------------------------------------------------


def _step(definition: Definition, block: str) -> dict[str, Any] | None:
    return next((step for step in definition.get("steps", []) if step["block"] == block), None)


def is_cleaning(definition: Definition) -> bool:
    return _step(definition, CLEAN) is not None


def is_about_data(definition: Definition) -> bool:
    return any(_step(definition, block) for block in (CLEAN, JOIN, TRAINING))


def starts_with(definition: Definition) -> str | None:
    """What starts a pipeline that has no time: a file, other tables, or a person."""
    found = (one for one in STARTS if _step(definition, one))
    return next((STARTS[one] for one in found), None)


def when_in_words(version: PipelineVersion) -> str:
    what = starts_with(version.definition)
    return WHEN[what] if what else calendar.in_words(version.schedule)


def reads(definition: Definition) -> list[str]:
    """The tables that a pipeline joins, the first one first."""
    if step := _step(definition, JOIN):
        return [step["config"]["base"], *(one["table"] for one in step["config"]["tables"])]
    if step := _step(definition, TRAINING):
        return [step["config"]["features"], step["config"]["outcomes"]]
    return []


# Versions ---------------------------------------------------------------


def current(dataset: Dataset, layer: str | None = None) -> DatasetVersion | None:
    """The version to use now: the one from the newest data, whenever it was made.

    Repeating an old run gives a table in gold with a higher number and older data, so there it is
    decided by the versions it was made from.
    """
    layer = layer or LAYER_OF[dataset.kind]
    found = [version for version in dataset.versions if version.layer == layer]
    if layer in ("bronze", "silver"):
        return max(found, key=lambda v: v.number, default=None)

    def age(version: DatasetVersion) -> tuple[int, int, int]:
        definition = version.detail.get("definition", 0)
        newest: dict[str, int] = {}
        for source in version.sources:
            newest[source["table"]] = max(newest.get(source["table"], 0), source["version"])
        return definition, sum(newest.values()), version.number

    return max(found, key=age, default=None)


def read_now(dataset: Dataset) -> list[DatasetVersion]:
    """The clean versions that make the table today: several, when its files only add."""
    newest = current(dataset, "silver")
    if newest is None:
        return []
    clean = {v.number: v for v in dataset.versions if v.layer == "silver"}
    files = [
        File(v.number, v.fingerprint, bool((v.rules or {}).get("adds")), v.number in clean)
        for v in dataset.versions
        if v.layer == "bronze"
    ]
    return [clean[number] for number in read_together(files, newest.number)]


def hold(db: Session, project_id: int) -> None:
    """One at a time in a project: a new table of gold, or a file that ended. Without it, neither
    sees the other, and the table stays empty with its data ready."""
    db.execute(select(Project.id).where(Project.id == project_id).with_for_update(key_share=True))


def tables_of(db: Session, project_id: int) -> dict[str, Dataset]:
    """Read again from the database: another run may have just left something."""
    found = db.scalars(
        select(Dataset)
        .where(Dataset.project_id == project_id)
        .order_by(Dataset.id)
        .execution_options(populate_existing=True)
    ).all()
    for dataset in found:
        db.refresh(dataset, ["versions"])
    return {dataset.key: dataset for dataset in found}


def settings_for(definition: Definition, tables: dict[str, Dataset]) -> dict[str, Any] | None:
    """The exact versions that a run will read; nothing while a table has none."""
    versions = {}
    for key in reads(definition):
        dataset = tables.get(key)
        version = current(dataset) if dataset else None
        if version is None:
            return None
        versions[key] = version.number
    return {definition["steps"][0]["id"]: {"versions": versions}} if versions else None


# Pipelines that Nexus starts ---------------------------------------------------------------


def start(
    db: Session,
    pipeline: Pipeline,
    settings: dict[str, Any],
    by: str,
    why: str,
    started_by: PipelineRun | None = None,
) -> PipelineRun:
    version = pipeline.current
    run = new_run(
        db,
        pipeline,
        version,
        engine_id=version.engine_id,
        trigger="data",
        started_by_run_id=started_by.id if started_by else None,
        as_of=calendar.day_of(now(), version.timezone),
        expected_at=now(),
        requested_by=by,
        settings=settings,
        actions=[],
    )
    act(run, "", why)
    return run


def clean_pipeline(db: Session, project: Project, by: str) -> Pipeline:
    """The one that cleans the files of a project; it is made with the first table."""
    hold(db, project.id)
    pipelines = db.scalars(select(Pipeline).where(Pipeline.project_id == project.id)).all()
    for pipeline in pipelines:
        if is_cleaning(pipeline.current.definition):
            return pipeline
    return add_pipeline(
        db,
        project,
        "Clean new files",
        "Takes each file from bronze to silver as soon as it is uploaded.",
        templates.cleaning(),
        by,
    )


def add_pipeline(
    db: Session,
    project: Project,
    name: str,
    description: str,
    definition: Definition,
    by: str,
    model=None,
) -> Pipeline:
    pipeline = Pipeline(
        project=project,
        model=model,
        key=_free_key(db, project, name),
        name=name,
        description=description,
        created_by=by,
    )
    db.add(pipeline)
    publish.add_version(db, pipeline, definition, by=by)
    audit.record(
        db,
        by,
        "pipeline.published",
        project=project,
        target=f"{name}, version 1",
        pipeline=pipeline.key,
    )
    return pipeline


def _free_key(db: Session, project: Project, name: str) -> str:
    base = publish.key_of(name)
    taken = set(db.scalars(select(Pipeline.key).where(Pipeline.project_id == project.id)))
    found, number = base, 2
    while found in taken:
        found = f"{base[:59]}-{number}"
        number += 1
    return found


# When a run ends ---------------------------------------------------------------


def collect(db: Session, run: PipelineRun) -> None:
    """Writes down the versions that a run left, and starts what waits for them."""
    if not is_about_data(run.version.definition):
        return
    new: list[DatasetVersion] = []
    for block in sorted(run.blocks, key=lambda b: b.attempt):
        result = block.result or {}
        if "quarantine" in result:
            _keep_quarantine(db, run, result)
        if block.state != "succeeded":
            continue
        for made in result.get("outputs", {}).values():
            if about := made.get("dataset"):
                version = _adopt(db, run, about)
                if version is not None:
                    new.append(version)
    db.flush()
    tables = {version.dataset.key for version in new if version.layer == "silver"}
    if tables:
        start_next(db, run, tables)


def _adopt(db: Session, run: PipelineRun, about: dict[str, Any]) -> DatasetVersion | None:
    """The new row of a version, or nothing when Nexus already had it."""
    dataset = db.scalar(
        select(Dataset).where(
            Dataset.project_id == run.pipeline.project_id,
            Dataset.kind == KIND_OF[about["layer"]],
            Dataset.folder == about["folder"],
        )
    )
    if dataset is None:
        return None
    known = select(DatasetVersion).where(
        DatasetVersion.dataset_id == dataset.id,
        DatasetVersion.layer == about["layer"],
        DatasetVersion.number == about["number"],
    )
    if there := db.scalar(known):
        # The same data and settings as before. If someone went back to them, it is in use again.
        newest = max(there.detail.get("definition", 0), run.version.number)
        there.detail = there.detail | {"definition": newest}
        return None
    return add_version(db, dataset, lake.open_folder(about["address"]), run=run)


def add_version(
    db: Session, dataset: Dataset, made: lake.Version, *, run: PipelineRun | None
) -> DatasetVersion:
    about = made.manifest
    detail = {name: about[name] for name in KEPT if about.get(name) is not None}
    if run is not None:
        detail["definition"] = run.version.number  # which version of its pipeline asked for it
    version = DatasetVersion(
        layer=about["layer"],
        number=made.number,
        address=made.folder,
        fingerprint=made.fingerprint,
        size_bytes=sum(file["bytes"] for file in about["files"]),
        rows=about["rows"],
        columns=about["columns"],
        sources=about["sources"],
        rules=about.get("rules"),
        detail=detail,
        run=run,
        created_by=about["made_by"],
    )
    dataset.versions.append(version)
    db.flush()
    return version


def _keep_quarantine(db: Session, run: PipelineRun, result: dict[str, Any]) -> None:
    """Beside the file as it arrived, also when it was not good enough for silver."""
    bronze = db.scalar(
        select(DatasetVersion).where(
            DatasetVersion.run_id == run.id, DatasetVersion.layer == "bronze"
        )
    )
    if bronze is not None:
        bronze.detail = bronze.detail | {"quarantine": result["quarantine"]}


def start_next(db: Session, run: PipelineRun, changed: set[str]) -> None:
    """Starts every pipeline that joins one of these tables, with the newest version of each.

    The pipelines are locked before looking at the versions, and always in the same order. If two
    tables end at the same time, the second one sees the version that the first one left.
    """
    hold(db, run.pipeline.project_id)
    waiting = db.scalars(
        select(Pipeline.id)
        .join(Dataset, Dataset.pipeline_id == Pipeline.id)
        .where(Pipeline.project_id == run.pipeline.project_id, Dataset.kind == "shared")
        .order_by(Pipeline.id)
    ).all()
    for pipeline_id in waiting:
        pipeline = db.scalar(
            select(Pipeline)
            .where(Pipeline.id == pipeline_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        db.refresh(pipeline, ["versions"])
        if not changed & set(reads(pipeline.current.definition)):
            continue
        tables = tables_of(db, pipeline.project_id)
        settings = settings_for(pipeline.current.definition, tables)
        if settings is None:
            continue
        names = " and ".join(sorted(tables[key].name for key in changed))
        why = f"Nexus started it, because {names} changed in run {run.number} of "
        why += f"{run.pipeline.name}."
        by = run.requested_by or pipeline.created_by
        ask(db, pipeline, settings, by, why, started_by=run)


def ask(
    db: Session,
    pipeline: Pipeline,
    settings: dict[str, Any],
    by: str,
    why: str,
    started_by: PipelineRun | None = None,
) -> PipelineRun:
    """One run with the newest versions. If one still waits, it reads those instead of others."""
    waiting = db.scalars(
        select(PipelineRun)
        .where(
            PipelineRun.pipeline_id == pipeline.id,
            PipelineRun.state == "requested",
            PipelineRun.engine_run_id.is_(None),
        )
        .order_by(PipelineRun.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).all()
    for run in waiting:
        run.settings = {
            step: (run.settings or {}).get(step, {}) | own for step, own in settings.items()
        }
        act(run, "", why)
    if not waiting:
        return start(db, pipeline, settings, by, why, started_by=started_by)
    if started_by is not None:
        waiting[-1].started_by_run_id = started_by.id
    return waiting[-1]

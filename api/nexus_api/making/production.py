"""The version in use: how good it is, month after month, and how much the customers changed."""

from __future__ import annotations

import re
from calendar import monthrange
from datetime import datetime
from functools import lru_cache
from typing import Any

from nexus_blocks import lake
from nexus_blocks.evaluate import score_shift
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api import audit
from nexus_api.clock import now
from nexus_api.config import get_settings
from nexus_api.deps import fail
from nexus_api.mail import Letter, Mailer, MailProblem
from nexus_api.making import scoring, training_sets, versions
from nexus_api.models import (
    Account,
    Evaluation,
    Model,
    ModelVersion,
    Pipeline,
    ProductionRequest,
    Project,
    ProjectMember,
    Training,
)
from nexus_api.pipelines.show import when
from nexus_api.training import RunSource, SourceUnavailable

SHIFT_LIMIT = 0.1
DAYS = re.compile(r"^(\d{4}-\d\d-\d\d) to (\d{4}-\d\d-\d\d)$")


def out(
    db: Session, project: Project, model: Model, source: RunSource | None, asked: int | None
) -> dict[str, Any]:
    trainings = {
        t.version_id: t
        for t in db.scalars(select(Training).where(Training.model_id == model.id))
        if t.version_id
    }
    evaluations = db.scalars(
        select(Evaluation)
        .where(Evaluation.model_id == model.id, Evaluation.status == "succeeded")
        .order_by(Evaluation.data_to, Evaluation.id)
    ).all()
    of: dict[int, list[Evaluation]] = {}
    for evaluation in evaluations:
        if evaluation.model_version_id:
            of.setdefault(evaluation.model_version_id, []).append(evaluation)
    shown = [
        version
        for version in reversed(model.versions)
        if version.stage != "retired" or version.id in of or version.id in trainings
    ]
    live = next((v for v in model.versions if v.stage == "production"), None)
    chosen = live
    if asked is not None:
        chosen = next((v for v in model.versions if v.version == asked), None)
        if chosen is None:
            raise fail(404, "not-found", "This model has no such version.")
    shift, no_shift = _shift(db, chosen, trainings.get(chosen.id) if chosen else None)
    scorer, no_score = _scorer(db, live, shown)
    records = _records(project, model, source)
    requests = _requests(db, model)
    return {
        "live": live.version if live else None,
        "versions": [
            {
                "version": version.version,
                "stage": version.stage,
                "notes": version.notes,
                "made_in_editor": version.id in trainings,
                "learned": _learned(trainings.get(version.id), records.get(version.training_run)),
                "evaluation": _evaluation(of[version.id][-1]) if version.id in of else None,
                "asked": requests.get(version.id),
            }
            for version in shown
        ],
        "months": [
            {"version": version.version, "points": points}
            for version in shown
            if (points := _months(of.get(version.id, []), trainings.get(version.id)))
        ],
        "auc_limit": _limit(of.get(live.id, []) if live else evaluations),
        "shift": shift,
        "no_shift": no_shift,
        "scorings": [scoring.out(one) for one in scoring.of_model(db, model)],
        # Nexus scores every customer when new features arrive, without anybody asking.
        "scores_by_itself": live is not None and scoring.why_not(db, live) is None,
        "stopped": scoring.why_stopped(db, live),
        "can_score": scorer,
        "no_score": no_score,
        "pipeline": _pipeline(db, model),
    }


def _records(project: Project, model: Model, source: RunSource | None) -> dict[str, Any]:
    try:
        runs = source.runs(project.key, model.key) if source else []
    except SourceUnavailable:
        return {}
    return {run.id: run.settings for run in runs}


def _learned(training: Training | None, settings: dict[str, Any] | None) -> dict | None:
    if training is not None:
        used = training.learned_from
        return {
            "days": used["days"]["train"],
            "rows": used["rows"]["train"],
            "features": _count(training),
        }
    settings = settings or {}
    days = _days(str(settings.get("trained_on", "")))
    rows = settings.get("records", settings.get("customers"))
    if days is None or not isinstance(rows, int | float):
        return None
    features = [name for name in str(settings.get("features", "")).split(",") if name.strip()]
    return {
        "days": days,
        "rows": int(rows),
        "features": len(features),
    }


def _days(said: str) -> list[str] | None:
    """The first and the last day of "2026-01-01 to 2026-05-31" or "January 2026 to May 2026"."""
    if found := DAYS.match(said):
        return [found[1], found[2]]
    try:
        first, last = (datetime.strptime(part, "%B %Y") for part in said.split(" to "))
    except ValueError:
        return None
    ends = monthrange(last.year, last.month)[1]
    return [first.date().isoformat(), last.replace(day=ends).date().isoformat()]


def _count(training: Training) -> int:
    version = training.training_set
    if version is None:
        return 0
    return max(len(version.columns) - 3, 0)  # without the customer, the day and the answer


def _evaluation(evaluation: Evaluation) -> dict[str, Any]:
    return {
        "id": evaluation.id,
        "name": evaluation.name,
        "rows": evaluation.report["rows"],
        "kpis": versions.results_out(evaluation.report),
    }


def _auc(evaluation: Evaluation) -> float | None:
    return next((k["value"] for k in evaluation.report["kpis"] if k["name"] == "auc"), None)


def _months(evaluations: list[Evaluation], training: Training | None) -> list[dict[str, Any]]:
    """One value for each month. An evaluation of several months at once has no month, but the
    test of the editor was also measured month by month."""
    found: dict[str, dict[str, Any]] = {}
    making = (training.making or {}) if training else {}
    for month in making.get("months", []):
        found[month["month"]] = month | {"evaluation": making.get("evaluation")}
    for one in evaluations:
        first, last, auc = one.data_from, one.data_to, _auc(one)
        if (
            auc is None
            or not first
            or not last
            or (first.year, first.month)
            != (
                last.year,
                last.month,
            )
        ):
            continue
        month = f"{first:%Y-%m}"
        about = {"month": month, "auc": auc, "rows": one.report["rows"], "evaluation": one.id}
        found[month] = about
    return [found[month] for month in sorted(found)]


def _limit(evaluations: list[Evaluation]) -> float | None:
    for evaluation in reversed(evaluations):
        for check in evaluation.report["checks"]:
            if check["kpi"] == "auc":
                return check["threshold"]
    return None


def _scorer(
    db: Session, live: ModelVersion | None, shown: list[ModelVersion]
) -> tuple[int | None, str | None]:
    order = [live, *shown] if live else shown
    for version in order:
        if scoring.why_not(db, version) is None:
            return version.version, None
    if live is not None:
        return None, scoring.why_not(db, live)
    return None, "No version was made in the editor yet, so there is none to score with here."


def _pipeline(db: Session, model: Model) -> dict[str, str] | None:
    """The one that scores at a time, if there is one."""
    found = db.scalars(
        select(Pipeline).where(Pipeline.model_id == model.id).order_by(Pipeline.id)
    ).all()
    for pipeline in found:
        version = pipeline.current
        steps = {step["block"] for step in version.definition["steps"]}
        if version.schedule and "score.batch@1" in steps and "model.train@1" not in steps:
            return {"key": pipeline.key, "name": pipeline.name}
    return None


# How much the customers changed ---------------------------------------------------------------


def _shift(
    db: Session, version: ModelVersion | None, training: Training | None
) -> tuple[dict[str, Any] | None, str | None]:
    if version is None:
        return None, "There is no version in production."
    if training is None:
        return None, (
            f"Version {version.version} was not made in the editor, so Nexus does not have the "
            "records that it learned from."
        )
    learned, features = training.training_set, scoring.features_of(db, training)
    if learned is None or features is None:
        return None, "The records that it learned from are no longer there."
    try:
        return {"version": version.version, "limit": SHIFT_LIMIT} | _measured(
            learned.address, features.address
        ), None
    except (lake.LakeError, training_sets.NotUsable, OSError):
        return None, "The records that it learned from are no longer there."


@lru_cache(maxsize=32)  # a version never changes, so neither does what separates two of them
def _measured(learned: str, features: str) -> dict[str, Any]:
    import pandas as pd

    made, gold = lake.open_folder(learned), lake.open_folder(features)
    if made is None or gold is None:
        raise lake.LakeError("one of the versions is gone")
    there = {column["name"] for column in gold.manifest["columns"]}
    names = [n for n in training_sets.features(made, only_numbers=True) if n in there]
    day = gold.manifest["day"]
    before = pd.read_parquet(made.file(lake.split_file("train")), columns=names)
    after = pd.read_parquet(gold.file(), columns=[*names, day])
    last = after[day].max()
    after = after[after[day] == last]
    part = made.manifest["parts"]["train"]
    found = [
        {
            "name": name,
            "shift": round(score_shift(before[name].astype(float), after[name].astype(float)), 4),
        }
        for name in names
    ]
    return {
        "features": sorted(found, key=lambda one: -one["shift"]),
        "trained_rows": part["rows"],
        "trained_days": part["days"],
        "new_rows": len(after),
        "new_day": last.isoformat(),
    }


# Asking an owner ---------------------------------------------------------------


def _requests(db: Session, model: Model) -> dict[int, dict[str, str]]:
    """The last request of each version that is still not in production."""
    found = db.scalars(
        select(ProductionRequest)
        .join(ModelVersion, ModelVersion.id == ProductionRequest.version_id)
        .where(ModelVersion.model_id == model.id, ModelVersion.stage != "production")
        .order_by(ProductionRequest.id)
    )
    return {
        one.version_id: {"by": one.asked_by, "of": one.owner, "at": when(one.created_at)}
        for one in found
    }


def ask(
    db: Session,
    project: Project,
    model: Model,
    version: ModelVersion,
    owner: str,
    by: str,
    mailer: Mailer | None,
) -> None:
    if version.stage == "production":
        raise fail(409, "already-there", "This version is already in production.")
    is_owner = (
        select(Account.id)
        .join(ProjectMember, ProjectMember.account_id == Account.id)
        .where(ProjectMember.project_id == project.id, ProjectMember.role == "owner")
        .where(Account.email == owner)
    )
    if db.scalar(is_owner) is None:
        raise fail(422, "not-owner", "Only an owner of this project can do it. Choose one.")
    db.add(ProductionRequest(version_id=version.id, asked_by=by, owner=owner, created_at=now()))
    target = f"{model.key} v{version.version}"
    audit.record(db, by, "production.asked", project=project, target=target, owner=owner)
    if mailer is None or owner.endswith("@nexus.example"):
        return
    name = " ".join(model.name.split())
    address = f"{get_settings().portal_url.rstrip('/')}/p/{project.key}/models/{model.key}"
    try:
        mailer.send(
            Letter(
                to=owner,
                subject=f"{by} asks you to put version {version.version} in production",
                text=(
                    f"{by} asks you to put version {version.version} of “{name}” in production. "
                    "Look at its results, and decide there.\n\n"
                    f"Open it: {address}/production"
                ),
            )
        )
    except MailProblem:
        pass  # it is written in Nexus, where the owner sees it


def check_approver(db: Session, version: ModelVersion, by: str) -> None:
    """Where the bank asks for it, nobody puts their own version in production."""
    if get_settings().other_approver and version.created_by == by:
        message = "You made this version, so another owner has to put it in production."
        raise fail(403, "own-version", message)

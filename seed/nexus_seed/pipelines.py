"""The sample pipelines, with a month of history made by the same blocks that Airflow runs.

Airflow never ran that history: it starts with the first time after the seed.
"""

import json
from collections.abc import Callable
from contextlib import redirect_stdout
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from io import StringIO

import numpy as np
from nexus_api import audit, clock
from nexus_api.models import BlockRun, Model, Pipeline, PipelineRun, PipelineVersion, Project
from nexus_api.pipelines import calendar, publish, show, sync
from nexus_blocks import files, templates
from nexus_blocks.definition import run_pipeline
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_seed import seed
from nexus_seed.story import MODEL, Story

# When each block starts and how long it takes, in seconds, as measured with Airflow.
TIMES = {
    "extract": (0.4, 2.3),
    "features": (3.8, 0.5),
    "score_new": (4.9, 1.0),
    "score_production": (4.8, 1.1),
    "evaluate": (6.6, 0.6),
    "check_limits": (7.7, 0.2),
}
WITH_TABLES = 3  # older runs keep their log and their numbers, not their tables
SILENCE = "MLflow did not answer: the connection was closed before the end."


@dataclass(frozen=True)
class Sample:
    key: str
    name: str
    description: str
    schedule: str
    definition: Callable[[Story, str], dict]
    mode: str = "trial"
    version: int | None = None
    finish_by: str | None = None
    days: int = 0
    late: int | None = None  # which run started late
    tried_twice: int | None = None  # which run needed a second try
    last_fails: bool = False
    paused_days: int | None = None


SAMPLES = [
    Sample(
        "card-default-daily",
        "Card default daily",
        "Scores the customers of each day with version 3, beside version 2.",
        "0 9 * * *",
        lambda story, _: templates.scoring(3, 2, extract=steady(story)),
        version=3,
        finish_by="09:30",
        days=30,
        late=9,
        tried_twice=14,
    ),
    Sample(
        "card-default-production",
        "Card default, production version",
        "Scores the customers of each day with version 2, the one in production.",
        "0 6 * * *",
        lambda story, _: templates.scoring(2, extract=steady(story)),
        mode="production",
        version=2,
        finish_by="07:00",
        days=29,
    ),
    Sample(
        "branch-applications-daily",
        "Branch applications daily",
        "Scores the applications that branches took the day before, with version 3.",
        "0 7 * * *",
        lambda story, last: templates.scoring(
            3, extract=steady(story) | {"rows": 2600, "gaps_on": [last]}
        ),
        version=3,
        finish_by="07:30",
        days=22,
        last_fails=True,
    ),
    Sample(
        "card-default-training",
        "Card default training",
        "Trains a new version with the latest customers and evaluates it.",
        "0 2 1 * *",
        lambda story, _: templates.training(learning=steady(story)),
        mode="manual",
        paused_days=14,
    ),
]


def steady(story: Story) -> dict:
    return {"steady_until": story.steady_until.isoformat()}


def add(db: Session, story: Story, say=print) -> None:
    """The pipelines that are missing. If a seed was cut short, the next one completes it."""
    project, seeded = seed.find(db)
    untouched = not seed.used_by_people(db, project, seeded)
    model = db.scalar(select(Model).where(Model.project_id == project.id, Model.key == MODEL))
    known = set(db.scalars(select(Pipeline.key).where(Pipeline.project_id == project.id)))
    for sample in SAMPLES:
        if sample.key in known:
            continue
        made = make(db, project, model, story, sample)
        db.commit()
        say(f"  the pipeline '{sample.name}' is published" + (f", {made} past runs" * bool(made)))
    if untouched:
        seeded.last_audit_id = seed.last_line(db, project)
        db.commit()


def make(
    db: Session,
    project: Project,
    model: Model,
    story: Story,
    sample: Sample,
    by: str = seed.TRAINER,
    paused_by: str = seed.EVALUATOR,
) -> int:
    """One pipeline with its past runs; the answer is how many."""
    now = datetime.now(UTC)
    zone = publish.get_settings().timezone
    times = calendar.between(sample.schedule, zone, now - timedelta(days=62), now)
    times = times[len(times) - sample.days :] if sample.days else []
    last = calendar.day_of(times[-1], zone).isoformat() if times else ""
    born = min([now - timedelta(days=31), *(t - timedelta(hours=20) for t in times[:1])])
    with clock.pretend(born):
        pipeline = Pipeline(
            project=project,
            model=model,
            key=sample.key,
            name=sample.name,
            description=sample.description,
            created_by=by,
            on_since=now,
        )
        db.add(pipeline)
        version = publish.add_version(
            db,
            pipeline,
            sample.definition(story, last),
            by=by,
            mode=sample.mode,
            model_version=sample.version,
            schedule=sample.schedule,
            finish_by=sample.finish_by,
        )
        version.starts_at = now
        _said(db, project, by, "pipeline.published", f"{sample.name}, version 1")
    if sample.paused_days is not None:
        with clock.pretend(now - timedelta(days=sample.paused_days)):
            pipeline.wanted, pipeline.paused_by = "paused", paused_by
            pipeline.paused_at = clock.now()
            _said(db, project, paused_by, "pipeline.paused", sample.name)
    for number, expected in enumerate(times, 1):
        _run(db, version, sample, number, expected, keeps=number > len(times) - WITH_TABLES)
    return len(times)


def _said(db: Session, project: Project, user: str, action: str, target: str) -> None:
    audit.record(db, user, action, project=project, target=target)
    db.flush()  # it takes its time from the clock now, while the clock still pretends


def _run(
    db: Session,
    version: PipelineVersion,
    sample: Sample,
    number: int,
    expected: datetime,
    keeps: bool,
) -> None:
    """One day: the blocks really run now, and are written down at the time they stand for."""
    random = np.random.default_rng([number, version.id])
    late = timedelta(minutes=34 if number == sample.late else 0)
    started = expected + late + timedelta(seconds=float(random.uniform(0.6, 1.8)))
    run = sync.new_run(
        db,
        version.pipeline,
        version,
        engine_id=version.engine_id,
        trigger="sample",
        as_of=calendar.day_of(expected, version.timezone),
        expected_at=expected,
        started_at=started,
        is_collected=True,
        settings={},
        actions=[
            {"at": expected.isoformat(), "user": "", "text": "It came with the sample project."}
        ],
    )
    with redirect_stdout(StringIO()):  # the blocks also print their log
        ended = run_pipeline(
            version.definition,
            pipeline=publish.about(version),
            models=version.models,
            dag_id=run.engine_id,
            run_id=f"sample-{run.number}",
            as_of=run.as_of,
        )
    finished, wait = started, timedelta()
    for block, code in ended.items():
        begins, lasts = TIMES[block]
        speed = float(random.uniform(0.85, 1.25))
        at = started + wait + timedelta(seconds=begins * speed)
        attempt = 1
        if number == sample.tried_twice and block == "score_new":
            wait = timedelta(minutes=publish.RETRY_MINUTES)
            _first_try(run, block, at)
            attempt, at = 2, at + wait
        end = at + timedelta(seconds=lasts * speed)
        result = _move(run, block, attempt, at, end)
        run.blocks.append(
            BlockRun(
                block=block,
                attempt=attempt,
                state="failed" if code else "succeeded",
                started_at=at,
                finished_at=end,
                result=result,
                message=(result["error"] or {}).get("message"),
            )
        )
        finished = max(finished, end)
    has_failed = any(ended.values())
    if has_failed != (sample.last_fails and expected == _last(sample, version)):
        raise RuntimeError(f"{sample.name}, {run.as_of}: this run should have ended otherwise")
    run.state = "failed" if has_failed else "succeeded"
    run.finished_at = finished + timedelta(seconds=0.5)
    if not keeps:
        for table in (files.root() / show.folder_of(run)).glob("*/try-*/*.parquet"):
            table.unlink()


def _last(sample: Sample, version: PipelineVersion) -> datetime:
    now = datetime.now(UTC)
    return calendar.between(sample.schedule, version.timezone, now - timedelta(days=2), now)[-1]


def _first_try(run: PipelineRun, block: str, at: datetime) -> None:
    """The try that failed because MLflow was away. The real one becomes the second."""
    folder = files.root() / show.folder_of(run) / block
    (folder / "try-1").rename(folder / "try-2")
    for path in (folder / "result.json", folder / "try-2" / "result.json"):
        path.write_text(path.read_text().replace("/try-1/", "/try-2/"))
    log = folder / "try-2" / "log.jsonl"
    log.write_text(log.read_text().replace("try 1.", "try 2."))
    end = at + timedelta(seconds=21)
    title = show.titles(run.version)[block]
    result = {
        "block": "score.batch@1",
        "status": "failed",
        "started_at": at.isoformat(),
        "finished_at": end.isoformat(),
        "outputs": {},
        "metrics": {},
        "error": {"kind": "outside", "message": SILENCE},
    }
    files.write_json(f"{show.folder_of(run)}/{block}/try-1/result.json", result)
    lines = [
        (at, "INFO", f"Started {title}, try 1. This run is about {run.as_of}."),
        (end, "ERROR", SILENCE),
    ]
    text = "".join(
        json.dumps({"at": when.isoformat(), "level": level, "text": said}) + "\n"
        for when, level, said in lines
    )
    (folder / "try-1" / "log.jsonl").write_text(text)
    first = {"started_at": at, "finished_at": end, "result": result, "message": SILENCE}
    run.blocks.append(BlockRun(block=block, attempt=1, state="failed", **first))


def _move(run: PipelineRun, block: str, attempt: int, at: datetime, end: datetime) -> dict:
    """Puts the times of a log and a result where they belong in the story."""
    parent = f"{show.folder_of(run)}/{block}"
    folder = f"{parent}/try-{attempt}"
    result = files.read_json(f"{folder}/result.json")
    began, over = (datetime.fromisoformat(result[k]) for k in ("started_at", "finished_at"))
    stretch = (end - at) / max(over - began, timedelta(milliseconds=1))
    path = files.root() / folder / "log.jsonl"
    lines = [json.loads(line) for line in path.read_text().splitlines()]
    for line in lines:
        passed = datetime.fromisoformat(line["at"]) - began
        line["at"] = (at + max(passed, timedelta()) * stretch).isoformat()
    path.write_text("".join(json.dumps(line, ensure_ascii=False) + "\n" for line in lines))
    result |= {"started_at": at.isoformat(), "finished_at": end.isoformat()}
    files.write_json(f"{folder}/result.json", result)
    if result["status"] == "succeeded":
        files.write_json(f"{parent}/result.json", result)
    return result

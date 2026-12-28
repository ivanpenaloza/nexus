"""What moves the trainings, the versions and the scores on, without anybody waiting for them.

Each step can be repeated: the state is in the database, and the runner knows its jobs by name.
One that breaks is written down as failed, and never stops the others.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api import db as database
from nexus_api.db import new_session
from nexus_api.making import scoring, trainings, versions
from nexus_api.making.jobs import JobRunner, get_runner
from nexus_api.making.recipe import WrongRecipe
from nexus_api.models import Scoring, Training
from nexus_api.pipelines.sync import is_mine

log = logging.getLogger(__name__)

LIVE_SECONDS, QUIET_SECONDS, AWAY_SECONDS = 0.5, 5, 10
ONLY_ONE = 728_102  # the lock that lets one copy of the API do this

wake = threading.Event()  # set when a person asks for something


def turn(db: Session, runner: JobRunner) -> bool:
    """One pass. Whether something is moving, so the next one should come soon."""
    if runner.libraries() is None:
        return False  # nothing would run; what waits goes on waiting
    try:
        scoring.ask_for_new_features(db)
        db.commit()
    except Exception:  # noqa: BLE001 - the others go on
        db.rollback()
        log.exception("the versions in production could not be looked at")
    moving = [
        *_each(db, runner, _trainings(db), trainings),
        *_each(db, runner, _makings(db), versions),
        *_each(db, runner, _scorings(db), scoring),
    ]
    for job in runner.ended():
        # Its owner has already written it down, or is gone.
        if job not in moving and not job.startswith("one-"):
            runner.forget(job)
    return bool(moving)


def _trainings(db: Session) -> list[Training]:
    waiting = select(Training).where(Training.state.in_(trainings.MOVING))
    return db.scalars(waiting.order_by(Training.id)).all()


def _makings(db: Session) -> list[Training]:
    # Few trainings have something to say here, and JSON is asked in another way in each database.
    recent = select(Training).where(Training.state == "finished", Training.version_id.is_(None))
    return [t for t in db.scalars(recent) if (t.making or {}).get("state") == "running"]


def _scorings(db: Session) -> list[Scoring]:
    waiting = select(Scoring).where(Scoring.state.in_(scoring.MOVING))
    return db.scalars(waiting.order_by(Scoring.id)).all()


def _each(db: Session, runner: JobRunner, found: list[Any], kind: Any) -> list[str]:
    """The jobs that are still wanted after this pass."""
    wanted = []
    for one in found:
        job = _move(db, runner, one, kind.advance, kind.broke, kind.job_of)
        if job is not None:
            wanted.append(job)
    return wanted


def _move(
    db: Session,
    runner: JobRunner,
    one: Any,
    advance: Callable[..., None],
    broke: Callable[..., None],
    job_of: Callable[..., str],
) -> str | None:
    kind, number = type(one), one.id
    # Held, so a person who stops it now waits until this look is written down.
    held = select(kind).where(kind.id == number).with_for_update()
    try:
        one = db.scalar(held.execution_options(populate_existing=True))
        if one is None or not _is_moving(one):
            db.rollback()
            return None
        job = job_of(one)
        advance(db, runner, one)
        still = _is_moving(one)
        db.commit()
        return job if still else None
    except Exception as problem:  # noqa: BLE001 - only this one is lost
        db.rollback()
        if not isinstance(problem, WrongRecipe):
            log.exception("%s %s broke", kind.__name__, number)
        one = db.scalar(held.execution_options(populate_existing=True))
        if one is not None:
            broke(one)
        db.commit()
        return None


def _is_moving(one: Training | Scoring) -> bool:
    if isinstance(one, Scoring):
        return one.state in scoring.MOVING
    return one.state in trainings.MOVING or (one.making or {}).get("state") == "running"


def loop(stop: threading.Event) -> None:
    """Turns until the API ends. Only one copy of the API does it at a time."""
    runner = get_runner()
    if runner is None:
        return
    for job in runner.ended():
        if job.startswith("one-"):  # whoever asked for that customer went away with the last API
            runner.forget(job)
    while not stop.is_set():
        try:
            with database.get_engine().connect() as lock:
                try:
                    while not stop.is_set():
                        pause = AWAY_SECONDS
                        if is_mine(lock, ONLY_ONE):
                            with new_session() as db:
                                pause = LIVE_SECONDS if turn(db, runner) else QUIET_SECONDS
                        wake.wait(pause)
                        wake.clear()
                finally:
                    lock.invalidate()  # really closed, so the lock never stays behind
        except Exception:  # noqa: BLE001 - the database went away: connect again
            log.exception("the loop of the trainings stopped")
            stop.wait(AWAY_SECONDS)

"""The loop between Nexus and the engine that runs its pipelines.

Every turn makes the engine match what people asked for and brings back what happened. Each step can
be repeated, so when either side stops, the next turn simply goes on from there.
"""

from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta
from typing import Any

from nexus_blocks import files, lake
from sqlalchemy import select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from nexus_api import audit
from nexus_api import db as database
from nexus_api.clock import aware, now
from nexus_api.db import new_session
from nexus_api.models import (
    BlockRun,
    EnginePart,
    PastJob,
    Pipeline,
    PipelineRun,
    PipelineVersion,
)
from nexus_api.pipelines import calendar, datasets, parts, publish
from nexus_api.pipelines.collect import collect
from nexus_api.pipelines.engine import (
    AlreadyThere,
    BlockTry,
    EngineDown,
    EngineRefused,
    EngineRun,
    NotThere,
    PipelineEngine,
    RunRequest,
    get_engine,
)
from nexus_api.pipelines.runs import act, new_run

log = logging.getLogger(__name__)

MOVING = ("requested", "queued", "running")
ENDED = ("succeeded", "failed", "stopped", "skipped", "not_run")
LIVE_SECONDS, QUIET_SECONDS = 2, 10
OVERLAP = timedelta(minutes=2)  # ask again for the last changes, in case two clocks differ
WAIT_FOR_LATE = timedelta(minutes=5)  # a run this late has not been forgotten yet
LOOK_BACK = timedelta(days=31)
ONLY_ONE = 728_101  # the lock that lets one copy of the API do this

wake = threading.Event()  # set when a person asks for something, so nobody waits for a turn


class Turn:
    """One pass of the loop."""

    def __init__(self, db: Session, engine: PipelineEngine) -> None:
        self.db, self.engine = db, engine

    def run(self) -> bool:
        """Whether something is moving, so the next turn should come soon."""
        try:
            self._health()
            self.db.commit()
            for step in (self._publish, self._match, self._send, self._bring, self._missed):
                step()
                self.db.commit()
        except EngineDown as silence:
            self.db.rollback()
            log.info("The engine is not answering: %s", silence)
            parts.heard(self.db, "api", False, checked_at=now().isoformat())
            self.db.commit()
            return False
        moving = select(PipelineRun.id).where(PipelineRun.state.in_(MOVING)).limit(1)
        waiting = select(PipelineVersion.id).where(
            PipelineVersion.ready == "waiting", PipelineVersion.retired_at.is_(None)
        )
        return bool(self.db.scalar(moving) or self.db.scalar(waiting.limit(1)))

    def _health(self) -> None:
        health = self.engine.health()
        parts.heard(
            self.db,
            "api",
            True,
            checked_at=now().isoformat(),
            version=health.version,
            places={"total": health.places_total, "used": health.places_used},
        )
        for name, part in health.parts.items():
            parts.heard(self.db, name, part.is_ok, part.last_at)

    # From Nexus to the engine -----------------------------------------------------------

    def _publish(self) -> None:
        """The engine has every version that can still run, and no other."""
        plans = []
        for version in self.db.scalars(select(PipelineVersion)):
            if self._is_over(version):
                continue
            plans.append(publish.plan_of(version))
            if self._has_past_days(version):
                plans.append(publish.plan_of(version, past=True))
        self.engine.publish(plans)

    def _is_over(self, version: PipelineVersion) -> bool:
        if version.retired_at is None:
            return False
        moving = select(PipelineRun.id).where(
            PipelineRun.version_id == version.id, PipelineRun.state.in_(MOVING)
        )
        return self.db.scalar(moving.limit(1)) is None

    def _has_past_days(self, version: PipelineVersion) -> bool:
        asked = select(PipelineRun.id).where(
            PipelineRun.version_id == version.id, PipelineRun.trigger == "past"
        )
        return self.db.scalar(asked.limit(1)) is not None

    def _match(self) -> None:
        """Whether the engine has read each pipeline, and whether it is on there as asked here."""
        there = {published.id: published for published in self.engine.published()}
        for version in self.db.scalars(select(PipelineVersion)):
            found, pipeline = there.get(version.engine_id), version.pipeline
            version.in_engine = found.wanted if found else None
            if found and found.problem:
                version.ready, version.ready_problem = "error", found.problem
            elif found:
                version.ready, version.ready_problem = "ready", None
            elif not self._is_over(version):
                version.ready = "waiting"
            if version.in_engine is None:
                continue
            version.read_at = found.read_at
            if version.retired_at:  # it starts nothing new, but its last runs can end
                is_held = version.in_engine == "paused" and (
                    pipeline.wanted == "paused" or self._is_over(version)
                )
                wanted = "paused" if is_held else "pausing"
            elif pipeline.wanted == "pausing" and version.in_engine == "paused":
                pipeline.wanted = wanted = "paused"  # its last run ended
            else:
                wanted = pipeline.wanted
            if wanted != version.in_engine:
                self.engine.set_wanted(version.engine_id, wanted)
                version.in_engine = wanted

    def _send(self) -> None:
        """Gives the engine the runs that people asked for."""
        asked = self.db.scalars(
            select(PipelineRun.id).where(PipelineRun.state == "requested").order_by(PipelineRun.id)
        ).all()
        busy_jobs = set(
            self.db.scalars(
                select(PipelineRun.past_job_id).where(PipelineRun.state.in_(("queued", "running")))
            )
        )
        for asked_id in asked:
            run = self.db.get(PipelineRun, asked_id, with_for_update=True, populate_existing=True)
            if run is None or run.state != "requested":
                continue  # someone stopped it a moment ago
            if run.past_job:  # one day at a time, so that a job can be paused or stopped
                was_sent = run.engine_run_id is not None  # maybe it arrived, so it goes on
                if not was_sent and run.past_job.state == "stopped":
                    self.db.delete(run)
                    continue
                is_held = run.past_job.state != "running" or run.past_job_id in busy_jobs
                if is_held and not was_sent:
                    continue
                busy_jobs.add(run.past_job_id)
            if run.trigger == "data" and run.engine_run_id is None and self._must_wait(run):
                continue
            if run.engine_run_id is None:
                # Its name is kept before it is sent. If the answer is lost, Nexus still knows
                # that the engine may have it.
                run.engine_run_id = f"nexus__{run.id}"
                self.db.commit()
                self.db.refresh(run, with_for_update=True)
                if run.state != "requested":
                    continue
            request = RunRequest(
                id=run.engine_run_id,
                as_of=run.as_of,
                settings=run.settings,
                requested_by=run.requested_by,
                note=run.note,
            )
            try:
                self.engine.start(run.engine_id, request)
            except NotThere:
                run.engine_run_id = None  # it has not read the pipeline yet
                continue
            except AlreadyThere:
                pass  # it arrived last time, and only the answer was lost
            except EngineRefused as no:
                run.engine_run_id = None
                run.state, run.finished_at, run.is_collected = "failed", now(), True
                act(run, "", f"It could not start: {no}")
                self._record_end(run)
                continue
            run.state = "queued"
            self.db.commit()  # the engine has it now, whatever happens next

    def _must_wait(self, run: PipelineRun) -> bool:
        """A run that Nexus started itself stays here while its pipeline is paused.

        One that joins tables also waits for the one before it: meanwhile, newer data only changes
        what it will read, so thirty files do not make thirty versions of the same table.
        """
        if run.pipeline.wanted != "on":
            return True
        if datasets.is_cleaning(run.version.definition):
            return False
        going = select(PipelineRun.id).where(
            PipelineRun.pipeline_id == run.pipeline_id,
            PipelineRun.state.in_(("queued", "running")),
        )
        return self.db.scalar(going.limit(1)) is not None

    # From the engine to Nexus -------------------------------------------------------------

    def _bring(self) -> None:
        detail = self.db.get(EnginePart, "api").detail
        seen = datetime.fromisoformat(detail["seen_until"]) if "seen_until" in detail else None
        asked_at = now()
        versions = {v.engine_id: v for v in self.db.scalars(select(PipelineVersion))}
        changed = {
            (told.pipeline, told.id): told
            for told in self.engine.runs(seen - OVERLAP if seen else None)
            if told.pipeline.removesuffix(publish.PAST) in versions
        }
        for told in changed.values():
            run = self._run_of(versions[told.pipeline.removesuffix(publish.PAST)], told)
            if run is not None:
                self._update(run, told)
                self.db.commit()
        moving = select(PipelineRun).where(
            PipelineRun.state.in_(("queued", "running")), PipelineRun.engine_run_id.is_not(None)
        )
        for run in self.db.scalars(moving).all():
            if (run.engine_id, run.engine_run_id) not in changed:
                self._update_blocks(run)
                self.db.commit()
        for job in self.db.scalars(select(PastJob).where(PastJob.state == "running")):
            left = select(PipelineRun.id).where(
                PipelineRun.past_job_id == job.id, PipelineRun.state.in_(MOVING)
            )
            if self.db.scalar(left.limit(1)) is None:
                job.state = "finished"
        parts.heard(self.db, "api", True, seen_until=asked_at.isoformat())

    def _run_of(self, version: PipelineVersion, told: EngineRun) -> PipelineRun | None:
        known = self.db.scalar(
            select(PipelineRun).where(
                PipelineRun.engine_id == told.pipeline, PipelineRun.engine_run_id == told.id
            )
        )
        if known or not told.is_scheduled:
            return known  # runs that someone started in the engine itself are not ours
        missed = self.db.scalar(
            select(PipelineRun).where(
                PipelineRun.pipeline_id == version.pipeline_id,
                PipelineRun.state == "missed",
                PipelineRun.expected_at == told.expected_at,
            )
        )
        run = missed or new_run(
            self.db,
            version.pipeline,
            version,
            engine_id=told.pipeline,
            trigger="schedule",
            as_of=calendar.day_of(told.expected_at, version.timezone),
            expected_at=told.expected_at,
            actions=[],
        )
        run.engine_id, run.engine_run_id, run.state = told.pipeline, told.id, "queued"
        run.is_collected = False  # a missed one had nothing to keep
        text = "The schedule started it."
        run.actions = [{"at": told.expected_at.isoformat(), "user": "", "text": text}]
        return run

    def look_at(self, run: PipelineRun) -> None:
        """Brings one run up to date at once, after a person did something to it."""
        self._update(run, self.engine.run(run.engine_id, run.engine_run_id))

    def _update(self, run: PipelineRun, told: EngineRun) -> None:
        self.db.flush()  # reading it again would lose what is not written yet
        self.db.refresh(run, with_for_update=True)  # a person may be changing it right now
        state = "stopped" if told.state == "failed" and run.stopped_by else told.state
        self._update_blocks(run, state)
        run.state, run.started_at = state, told.started_at
        run.finished_at = told.finished_at if state not in MOVING else None
        if state in MOVING:
            run.is_collected = False
        elif not run.is_collected:
            try:
                with self.db.begin_nested():
                    collect(self.db, run)
            except OperationalError:
                raise  # the database was busy or away: the next turn does it again
            except Exception:  # noqa: BLE001 - what one run left must not stop the others
                log.exception("the results of run %s could not be kept", run.id)
                run.is_collected = True
                act(run, "", "Its results could not be kept in the project.")
            self._record_end(run)

    def _record_end(self, run: PipelineRun) -> None:
        audit.record(
            self.db,
            run.requested_by or "Schedule",
            f"run.{run.state}",
            project=run.pipeline.project,
            target=f"{run.pipeline.name}, run {run.number}",
            pipeline=run.pipeline.key,
            run_number=run.number,
        )

    def _update_blocks(self, run: PipelineRun, run_state: str = "running") -> None:
        try:
            newest = self.engine.blocks(run.engine_id, run.engine_run_id)
        except EngineRefused:
            return
        known = {(block.block, block.attempt): block for block in run.blocks}
        for told in newest:
            earlier = [n for n in range(1, told.attempt) if not _is_known(known, told.block, n)]
            if earlier:
                for old in self.engine.tries(run.engine_id, run.engine_run_id, told.block):
                    if old.attempt in earlier:
                        self._write(run, known, old, run_state)
            if told.attempt > 0 or (told.block, 0) in known or told.state != "waiting":
                self._write(run, known, told, run_state)

    def _write(
        self,
        run: PipelineRun,
        known: dict[tuple[str, int], BlockRun],
        told: BlockTry,
        run_state: str,
    ) -> None:
        name, attempt, state = told.block, told.attempt, told.state
        block = known.get((name, attempt))
        if block is None:
            block = known[name, attempt] = BlockRun(block=name, attempt=attempt, state="waiting")
            run.blocks.append(block)
        if state in ("succeeded", "failed") and not block.result:
            folder = lake.run_folder(run.engine_id, run.engine_run_id)
            block.result = files.read_json(f"{folder}/{name}/try-{attempt}/result.json")
        if state == "skipped" and block.state != "skipped" and run_state in ("failed", "stopped"):
            state = "not_run"  # nobody skipped it: the run ended before
        elif state == "failed" and run_state == "stopped" and not _failed_alone(block):
            state = "stopped"
        block.state, block.retry_at = state, told.retry_at
        block.started_at, block.finished_at = told.started_at, told.finished_at
        block.message = _message(block, told)

    # What did not happen ----------------------------------------------------------------

    def _missed(self) -> None:
        """Times that passed without a run, for example with the computer off."""
        if parts.steady_for(self.db.get(EnginePart, "scheduler")) < 60:
            return  # it may be about to start the latest one
        until = now() - WAIT_FOR_LATE
        for pipeline in self.db.scalars(select(Pipeline).where(Pipeline.wanted == "on")).all():
            version = pipeline.current
            if not version.schedule or version.ready != "ready":
                continue
            since = max(aware(pipeline.on_since), aware(version.created_at), now() - LOOK_BACK)
            expected = calendar.between(version.schedule, version.timezone, since, until)
            if not expected:
                continue
            there = {
                aware(at)
                for at in self.db.scalars(
                    select(PipelineRun.expected_at).where(
                        PipelineRun.pipeline_id == pipeline.id, PipelineRun.expected_at >= since
                    )
                )
            }
            for at in expected:
                if at not in there:
                    new_run(
                        self.db,
                        pipeline,
                        version,
                        engine_id=version.engine_id,
                        trigger="schedule",
                        as_of=calendar.day_of(at, version.timezone),
                        expected_at=at,
                        state="missed",
                        is_collected=True,
                        actions=[],
                    )


def _is_known(known: dict[tuple[str, int], BlockRun], name: str, attempt: int) -> bool:
    block = known.get((name, attempt))
    return block is not None and block.state in ENDED


def _failed_alone(block: BlockRun) -> bool:
    """Whether the block itself said that it failed, and not the person who stopped the run."""
    return (block.result or {}).get("status") == "failed"


def _message(block: BlockRun, told: BlockTry) -> str | None:
    if block.state == "stopped":
        return "Someone stopped the run."
    if block.state != "failed":
        return None
    if _failed_alone(block):
        return block.result["error"]["message"]
    return told.reason or "The block stopped without saying why."


def loop(stop: threading.Event) -> None:
    """Turns until the API ends. Only one copy of the API does it at a time."""
    from nexus_api.tracker import TrackerLink, get_tracker

    engine, tracker = get_engine(), get_tracker()
    if engine is None and tracker is None:
        return
    link = TrackerLink(tracker) if tracker else None
    while not stop.is_set():
        try:
            with database.get_engine().connect() as lock:
                try:
                    _turns(stop, lock, engine, link)
                finally:
                    lock.invalidate()  # really closed, so the lock never stays behind
        except Exception:  # noqa: BLE001 - the database went away: connect again
            log.exception("the loop lost its connection to the database")
            stop.wait(QUIET_SECONDS)


def _turns(stop: threading.Event, lock: Any, engine: PipelineEngine | None, link: Any) -> None:
    while not stop.is_set():
        if not _is_mine(lock):
            stop.wait(QUIET_SECONDS)
            continue
        moving = False
        try:
            with new_session() as db:
                if engine:
                    moving = Turn(db, engine).run()
                if link:
                    link.turn(db)
        except Exception:  # noqa: BLE001 - the next turn starts again from what is known
            log.exception("a turn did not end")
        wake.wait(LIVE_SECONDS if moving else QUIET_SECONDS)
        wake.clear()


def _is_mine(lock: Any) -> bool:
    return is_mine(lock, ONLY_ONE)


def is_mine(lock: Any, key: int) -> bool:
    """Whether this copy of the API is the one that does it. The first one that asks has it."""
    if lock.dialect.name != "postgresql":
        return True
    mine = lock.execute(text("SELECT pg_try_advisory_lock(:key)"), {"key": key}).scalar()
    lock.commit()
    return bool(mine)

"""Changes that the assistant writes down for the person to confirm.

The AI has no tool that changes anything: it can only fill in one of the ``Change`` classes below.
Each says who may ask for it, what the person will read, and what happens after Confirm. What is
not in this list cannot be done through the assistant: deleting, people and roles, stages,
publishing pipelines, marking results and passwords are left out on purpose.

To add one, write its class here; its tool appears by itself.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import ClassVar
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from nexus_api import audit
from nexus_api.assistant import ownership, rank
from nexus_api.assistant.screens import Place, link
from nexus_api.clock import aware, now
from nexus_api.deps import fail
from nexus_api.models import Account, ChatProposal, Pipeline
from nexus_api.pipelines import actions, calendar, datasets, show, sync
from nexus_api.pipelines.engine import PipelineEngine
from nexus_api.routers import comparisons
from nexus_api.routers.evaluations import find_evaluation
from nexus_api.schemas import ComparisonIn, ComparisonPatch, ComparisonSettings

MINUTES = 10
MOST_AN_HOUR = 20
# What the Compare page starts with; see FIRST_CHARTS in portal/src/compare/chart-kinds.tsx.
FIRST_CHARTS = ["kpis", "luck", "recipe", "curves", "settings", "learning", "history", "table"]


@dataclass(frozen=True)
class Plan:
    """What the person reads before confirming, and the screen it is about."""

    title: str
    lines: list[str]
    address: str


@dataclass(frozen=True)
class Done:
    text: str
    address: str


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: ClassVar[str]
    about: ClassVar[str]
    button: ClassVar[str]

    project: str = Field(description="Key of the project")

    def plan(self, db: Session, caller: Account) -> Plan:
        """Checks that the person may do it and that it makes sense, and says it in words."""
        raise NotImplementedError

    def do(self, db: Session, caller: Account, engine: PipelineEngine | None) -> Done:
        raise NotImplementedError


KINDS: dict[str, type[Change]] = {}


def kind(change: type[Change]) -> type[Change]:
    KINDS[change.name] = change
    return change


def _to(db: Session, caller: Account, **place) -> str:
    return link(db, caller, Place(**place)).to


# Comparisons ---------------------------------------------------------------


def _names(db: Session, project, ids: list[int]) -> list[str]:
    found = [find_evaluation(db, project, number) for number in ids]
    return [f"{one.name}, {rank.name_of(one)}" for one in found]


class _WithEvaluations(Change):
    def _settings(self, ids: list[int], charts: list[str]) -> ComparisonSettings:
        ids = list(dict.fromkeys(ids))
        if not 2 <= len(ids) <= 8:
            raise fail(422, "bad-number", "A comparison has from 2 to 8 evaluations.")
        return ComparisonSettings(evaluations=ids, baseline=ids[0], charts=charts)


@kind
class SaveComparison(_WithEvaluations):
    name = "save_comparison"
    about = "Save a comparison of 2 to 8 evaluations in a project, for everyone in it."
    button = "Save it"

    title: str = Field(min_length=1, max_length=80, description="Name of the comparison")
    evaluations: list[int] = Field(description="Ids; the first is the one others are compared to")

    def plan(self, db: Session, caller: Account) -> Plan:
        project = ownership.project(db, caller, self.project)
        ids = self._settings(self.evaluations, FIRST_CHARTS).evaluations
        to = _to(db, caller, screen="compare", project=project.key, evaluations=ids)
        lines = [f"In the project {project.name}", *_names(db, project, ids)]
        return Plan(f"Save the comparison “{self.title.strip()}”", lines, to)

    def do(self, db: Session, caller: Account, engine: PipelineEngine | None) -> Done:
        project = ownership.project(db, caller, self.project)
        settings = self._settings(self.evaluations, FIRST_CHARTS)
        body = ComparisonIn(name=self.title, settings=settings)
        saved = comparisons.save_comparison(body, project, db, caller)
        to = _to(db, caller, screen="compare", project=project.key, comparison=saved.id)
        return Done(f"Saved as “{saved.name}”.", to)


@kind
class ChangeComparison(_WithEvaluations):
    name = "change_comparison"
    about = "Rename a saved comparison that the person created, or change its evaluations."
    button = "Change it"

    comparison: int
    title: str | None = Field(None, min_length=1, max_length=80, description="The new name")
    evaluations: list[int] | None = Field(None, description="All its evaluations from now on")

    def plan(self, db: Session, caller: Account) -> Plan:
        found = ownership.comparison(db, caller, self.project, self.comparison)
        if not self.title and not self.evaluations:
            raise fail(422, "nothing", "Say the new name or the new evaluations.")
        project, lines = ownership.project(db, caller, self.project), []
        if self.title:
            lines.append(f"New name: {self.title.strip()}")
        if self.evaluations:
            self._settings(self.evaluations, found.settings["charts"])
            lines += ["Now it has:", *_names(db, project, found.settings["evaluations"])]
            lines += ["It will have:", *_names(db, project, list(dict.fromkeys(self.evaluations)))]
        to = _to(db, caller, screen="compare", project=project.key, comparison=found.id)
        return Plan(f"Change the comparison “{found.name}”", lines, to)

    def do(self, db: Session, caller: Account, engine: PipelineEngine | None) -> Done:
        found = ownership.comparison(db, caller, self.project, self.comparison)
        project = ownership.project(db, caller, self.project)
        settings = None
        if self.evaluations:
            settings = self._settings(self.evaluations, found.settings["charts"])
        body = ComparisonPatch(name=self.title, settings=settings)
        saved = comparisons.change_comparison(found.id, body, project, db, caller)
        to = _to(db, caller, screen="compare", project=project.key, comparison=saved.id)
        return Done(f"Changed “{saved.name}”.", to)


# Pipelines ---------------------------------------------------------------


class _OfPipeline(Change):
    pipeline: str = Field(description="Key of the pipeline")

    def _found(self, db: Session, caller: Account) -> Pipeline:
        return ownership.pipeline(db, caller, self.project, self.pipeline)

    def _address(self, db: Session, caller: Account, run: int | None = None) -> str:
        place = {"project": self.project, "pipeline": self.pipeline, "run": run}
        return _to(db, caller, screen="pipeline", **place)


@kind
class StartRun(_OfPipeline):
    name = "start_run"
    about = "Run a pipeline that the person created, now, for one day."
    button = "Run it"

    day: date | None = Field(None, description="The day it is about; empty for today")

    def _day(self, pipeline: Pipeline) -> date:
        return self.day or calendar.day_of(now(), pipeline.current.timezone)

    def plan(self, db: Session, caller: Account) -> Plan:
        pipeline = self._found(db, caller)
        version = pipeline.current
        actions.not_by_hand(version)
        if self._day(pipeline) > calendar.day_of(now(), version.timezone):
            raise fail(422, "bad-day", "A run cannot be about a day that has not come yet.")
        lines = [
            f"For {self._day(pipeline):%A %-d %B %Y}",
            f"With version {version.number} of the pipeline",
        ]
        return Plan(f"Run {pipeline.name}", lines, self._address(db, caller))

    def do(self, db: Session, caller: Account, engine: PipelineEngine | None) -> Done:
        pipeline = self._found(db, caller)
        run = actions.start(db, pipeline, self._day(pipeline), caller.email)
        return Done(f"Run {run.number} was asked for.", self._address(db, caller, run.number))


class _OfRun(_OfPipeline):
    run: int = Field(description="Number of the run")

    def _run(self, db: Session, caller: Account):
        return ownership.run(db, caller, self.project, self.pipeline, self.run)


@kind
class StopRun(_OfRun):
    name = "stop_run"
    about = "Stop a run that is going, of a pipeline that the person created."
    button = "Stop it"

    def plan(self, db: Session, caller: Account) -> Plan:
        run = self._run(db, caller)
        if run.state not in sync.MOVING:
            raise fail(409, "run-ended", f"Run {run.number} has already ended.")
        lines = [f"It is for {run.as_of:%A %-d %B %Y}", "Blocks that have ended keep their results"]
        title = f"Stop run {run.number} of {run.pipeline.name}"
        return Plan(title, lines, self._address(db, caller, run.number))

    def do(self, db: Session, caller: Account, engine: PipelineEngine | None) -> Done:
        run = self._run(db, caller)
        actions.stop(db, engine, run, caller.email)
        return Done(f"Run {run.number} was stopped.", self._address(db, caller, run.number))


@kind
class RepeatRun(_OfRun):
    name = "repeat_run"
    about = "Run again a run that has ended, from the start or from one of its blocks."
    button = "Run it again"

    block: str | None = Field(None, description="Id of the block to start from; empty for all")

    def plan(self, db: Session, caller: Account) -> Plan:
        run = self._run(db, caller)
        if run.state in sync.MOVING:
            raise fail(409, "run-going", f"Run {run.number} has not ended yet.")
        step = show.step_of(run, self.block) if self.block else None
        if self.block and step is None:
            raise fail(404, "not-found", "The run has no such block.")
        lines = [f"It is for {run.as_of:%A %-d %B %Y}"]
        if not show.is_in_engine(run):
            lines.append("It is too old to continue, so a new run is made for the same day")
        elif step:
            lines.append(f"From the block {step['title']} on")
        else:
            lines.append("From the start")
        title = f"Run again run {run.number} of {run.pipeline.name}"
        return Plan(title, lines, self._address(db, caller, run.number))

    def do(self, db: Session, caller: Account, engine: PipelineEngine | None) -> Done:
        run = self._run(db, caller)
        new = actions.again(db, engine, run, self.block, "", caller.email)
        return Done(f"Run {new.number} was asked for.", self._address(db, caller, new.number))


class _TurnPipeline(_OfPipeline):
    wanted: ClassVar[str]
    says: ClassVar[tuple[str, str, str]]  # the title, what it means and what was done

    def plan(self, db: Session, caller: Account) -> Plan:
        pipeline = self._found(db, caller)
        if (pipeline.wanted == "on") == (self.wanted == "on"):
            state = "on" if pipeline.wanted == "on" else "paused"
            raise fail(409, "already", f"{pipeline.name} is already {state}.")
        lines = [self.says[1], f"When it runs: {datasets.when_in_words(pipeline.current)}"]
        return Plan(f"{self.says[0]} {pipeline.name}", lines, self._address(db, caller))

    def do(self, db: Session, caller: Account, engine: PipelineEngine | None) -> Done:
        pipeline = self._found(db, caller)
        actions.set_wanted(db, pipeline, self.wanted, caller.email)
        return Done(f"{pipeline.name} {self.says[2]}.", self._address(db, caller))


@kind
class PausePipeline(_TurnPipeline):
    name = "pause_pipeline"
    about = "Pause a pipeline that the person created: it stops running at its time."
    button = "Pause it"
    wanted = "pausing"
    says = ("Pause", "A run that is going ends first; no other starts by itself", "is paused")


@kind
class TurnOnPipeline(_TurnPipeline):
    name = "turn_on_pipeline"
    about = "Turn on a paused pipeline that the person created."
    button = "Turn it on"
    wanted = "on"
    says = ("Turn on", "It runs again when it has to", "is on")


@kind
class ChangeTime(_OfPipeline):
    name = "change_time"
    about = "Change when a pipeline that the person created runs, and when it must have ended."
    button = "Change its time"

    schedule: str = Field(
        description="Five fields, as in 0 9 * * 1-5: minute, hour, day, month, day of the week"
    )
    finish_by: str | None = Field(None, description="As in 09:30; empty for no limit")

    def plan(self, db: Session, caller: Account) -> Plan:
        pipeline = self._found(db, caller)
        actions.check_schedule(self.schedule, self.finish_by)
        old = pipeline.current
        actions.only_by_data(old)
        if (old.schedule, old.finish_by) == (self.schedule, self.finish_by):
            raise fail(409, "already", "It already runs at that time.")
        upcoming = calendar.next_times(self.schedule, old.timezone, now(), 1)[0]
        local = upcoming.astimezone(ZoneInfo(old.timezone))
        lines = [
            f"Now: {_when(old.schedule, old.finish_by)}",
            f"It will be: {_when(self.schedule, self.finish_by)}",
            f"The first time: {local:%A %-d %B at %H:%M}, {old.timezone}",
        ]
        return Plan(f"Change the time of {pipeline.name}", lines, self._address(db, caller))

    def do(self, db: Session, caller: Account, engine: PipelineEngine | None) -> Done:
        pipeline = self._found(db, caller)
        actions.change_schedule(db, pipeline, self.schedule, self.finish_by, caller.email)
        text = f"{pipeline.name} now runs: {_when(self.schedule, self.finish_by)}."
        return Done(text, self._address(db, caller))


def _when(schedule: str | None, finish_by: str | None) -> str:
    return calendar.in_words(schedule) + (f", to end by {finish_by}" if finish_by else "")


# From a proposal to a change ---------------------------------------------------------------


def write_down(db: Session, caller: Account, chat_id: int | None, change: Change) -> ChatProposal:
    plan = change.plan(db, caller)
    proposal = ChatProposal(
        account_id=caller.id,
        chat_id=chat_id,
        kind=change.name,
        settings=change.model_dump(mode="json"),
        title=plan.title[:200],
        lines=plan.lines,
        button=change.button,
        address=plan.address,
        expires_at=now() + timedelta(minutes=MINUTES),
    )
    db.add(proposal)
    db.commit()
    return proposal


def out(proposal: ChatProposal) -> dict:
    state = proposal.state
    if state == "open" and aware(proposal.expires_at) <= now():
        state = "expired"
    return {
        "id": proposal.id,
        "title": proposal.title,
        "lines": proposal.lines,
        "button": proposal.button,
        "state": state,
        "result": proposal.result,
        "to": proposal.address,
        "expires_at": show.when(proposal.expires_at),
    }


def _theirs(db: Session, caller: Account, number: int) -> ChatProposal:
    found = db.get(ChatProposal, number)
    if found is None or found.account_id != caller.id:
        raise fail(404, "not-found", "There is no such change to confirm.")
    return found


def cancel(db: Session, caller: Account, number: int) -> ChatProposal:
    proposal = _theirs(db, caller, number)
    _decide(db, proposal, "cancelled")
    db.commit()
    db.refresh(proposal)
    return proposal


def confirm(
    db: Session, caller: Account, number: int, engine: PipelineEngine | None
) -> ChatProposal:
    """Does it, once, if everything the person read is still true and still allowed."""
    proposal = _theirs(db, caller, number)
    db.scalar(select(Account).where(Account.id == caller.id).with_for_update())
    _check_limit(db, caller)
    _decide(db, proposal, "confirmed")
    try:
        change = KINDS[proposal.kind].model_validate(proposal.settings)
        plan = change.plan(db, caller)
        if (plan.title[:200], plan.lines) != (proposal.title, proposal.lines):
            raise fail(409, "changed", "Something changed since this was written. Ask again.")
        with audit.through("the assistant"):
            done = change.do(db, caller, engine)
    except HTTPException as no:
        db.rollback()
        if no.status_code != 503:  # the engine is down: the same button can work in a while
            message = no.detail["message"]
            _decide(db, proposal, "failed", message)
            db.commit()
        raise
    db.execute(
        update(ChatProposal)
        .where(ChatProposal.id == number)
        .values(result=done.text, address=done.address)
    )
    db.commit()
    db.refresh(proposal)
    return proposal


def _decide(db: Session, proposal: ChatProposal, state: str, result: str = "") -> None:
    """Only the first decision counts, also when two arrive at the same moment."""
    changed = db.execute(
        update(ChatProposal)
        .where(
            ChatProposal.id == proposal.id,
            ChatProposal.state == "open",
            ChatProposal.expires_at > now(),
        )
        .values(state=state, decided_at=now(), result=result)
        .execution_options(synchronize_session=False)
    )
    if changed.rowcount == 1:
        return
    db.rollback()
    db.refresh(proposal)
    if proposal.state == "open":
        raise fail(409, "expired", f"This was only valid for {MINUTES} minutes. Ask again.")
    raise fail(409, "decided", "This was already answered.")


def _check_limit(db: Session, caller: Account) -> None:
    recent = db.scalar(
        select(func.count())
        .select_from(ChatProposal)
        .where(
            ChatProposal.account_id == caller.id,
            ChatProposal.state == "confirmed",
            ChatProposal.decided_at > now() - timedelta(hours=1),
        )
    )
    if recent >= MOST_AN_HOUR:
        db.rollback()
        message = f"The assistant makes up to {MOST_AN_HOUR} changes an hour for each person."
        raise fail(429, "too-many-changes", message)

"""What a person could ask on the screen they have open, before they write anything.

Nexus chooses the questions, not the AI: they come at once and cost nothing. Each one is about
something that is really there. A project without evaluations is never offered a question about a
KPI, and nobody is offered a change that the assistant would refuse. To add a screen, write its
function with ``@on``.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api import tables
from nexus_api.assistant import ownership, rank, screens
from nexus_api.assistant.screens import Place
from nexus_api.deps import ProjectAccess
from nexus_api.making import scoring, trainings, workspace
from nexus_api.making.editors import get_editors
from nexus_api.models import Account, Evaluation, Model, Pipeline, Project, ProjectMember, Training
from nexus_api.pipelines import datasets, parts, show
from nexus_api.routers.evaluations import find_evaluation, latest_evaluations
from nexus_api.routers.pipelines import _find_run, find_pipeline, list_pipelines
from nexus_api.routers.projects import list_projects
from nexus_api.routers.registry import find_model, list_models
from nexus_api.routers.shares import shared_with_me

MOST = 4
LONGEST_NAME = 40
FAVOURITE = "ks"  # the KPI of the bank, when an evaluation has it

Ideas = tuple[str, list[str]]  # what the chat asks, and what the person could answer
FIRST_TABLE = ["What are bronze, silver and gold?", "How do I add my first table?"]
FIRST_PIPELINE = ["What is a pipeline for?", "How do I make a pipeline?"]

SCREENS: dict[str, Callable[[Session, Account, Place], Ideas]] = {}


def on(*names: str):
    def add(run: Callable[[Session, Account, Place], Ideas]):
        SCREENS.update(dict.fromkeys(names, run))
        return run

    return add


def for_screen(db: Session, caller: Account, path: str, search: str) -> dict[str, Any]:
    here = screens.seen(db, caller, path, search)
    here.pop("title", None)
    place = Place.model_validate(here or {"screen": "projects"})
    title, ideas = SCREENS[place.screen](db, caller, place)
    return {"title": title, "ideas": list(dict.fromkeys(ideas))[:MOST]}


def _short(name: str) -> str:
    return name if len(name) <= LONGEST_NAME else name[: LONGEST_NAME - 1].rstrip() + "…"


def _project(db: Session, caller: Account, place: Place) -> Project:
    return ProjectAccess("viewer")(place.project, db, caller)


# Projects ---------------------------------------------------------------


@on("projects")
def _projects(db: Session, caller: Account, place: Place) -> Ideas:
    mine = list_projects(db, caller)
    if not mine:
        return "Welcome to Nexus. Where do we start?", [
            "How do I create my first project?",
            "What can I do in Nexus?",
            "What is an evaluation?",
        ]
    ideas = []
    if any(p["needs_person"] for p in list_pipelines(db, caller)["pipelines"]):
        ideas.append("What needs my attention today?")
    if len(mine) > 1:
        ideas.append("What does each of my projects have?")
    busiest = max(mine, key=lambda p: p.evaluations)
    ideas.append(f"What changed lately in {_short(busiest.name)}?")
    empty = next((p for p in mine if not p.evaluations), None)
    if empty:
        ideas.append(f"What is missing in {_short(empty.name)} to see its first KPIs?")
    return "What do you need from your projects?", [*ideas, "How do I create a project?"]


@on("project")
def _one_project(db: Session, caller: Account, place: Place) -> Ideas:
    project = _project(db, caller, place)
    models, name = list_models(project, db), _short(project.name)
    title = f"What do you need in {name}?"
    match place.tab:
        case "people":
            return title, [
                "What can a viewer, an editor and an owner do?",
                "How do I add a person?",
                f"Who changed something in {name} lately?",
            ]
        case "activity":
            return title, [
                f"What changed this week in {name}?",
                f"What did I change in {name}?",
                "Did anybody change the stage of a version?",
            ]
        case "data":
            return title, _about_data(db, project)
        case "pipelines":
            found = list_pipelines(db, caller)["pipelines"]
            here = [p for p in found if p["project"] == project.key]
            return title, _about_pipelines(here) or FIRST_PIPELINE
    if not models:
        return f"{name} has no models yet. What do you want to do?", [
            "How do I register the first model?",
            "What do I need to evaluate a model?",
            f"What is {name} for?",
        ]
    measured = {model.id: latest_evaluations(db, model) for model in models}
    model = max(models, key=lambda m: len(measured[m.id]))
    found = measured[model.id]
    if place.tab == "map":
        ideas = ["How do I add a map?", "Which kinds of map are there?"]
        if any((one.report or {}).get("regions") for one in found):
            ideas.insert(0, f"In which states does {_short(model.name)} work worst?")
        return title, ideas
    if place.tab == "evaluations" and found:
        newest = found[-1]
        return title, [
            *_comparing(model, found),
            f"What does the evaluation {_short(newest.name)} say?",
            f"Print the evaluation {_short(newest.name)}",
        ]
    several = ["What does each model of this project predict?"] if len(models) > 1 else []
    return title, [*_about_model(model, found)[: MOST - len(several)], *several]


def _about_data(db: Session, project: Project) -> list[str]:
    """What stopped first; then what is there."""
    found = datasets.tables_of(db, project.id)
    if not found:
        return FIRST_TABLE
    ideas, shown = [], [tables.out(db, one, found) for one in found.values()]
    if stopped := next((one for one in shown if one["state"] == "stopped"), None):
        ideas.append(f"Why did {_short(stopped['name'])} stop?")
    if any(one["state"] == "moving" for one in shown):
        ideas.append("What is Nexus making now?")
    if gold := next((one for one in shown if one["kind"] == "shared" and one["rows"]), None):
        ideas.append(f"What is {_short(gold['name'])} made from?")
    if any(one["kind"] == "training" and one["rows"] for one in shown):
        ideas.append("How were the training, validation and test data separated?")
    return [*ideas, "Which days does each table cover?", *FIRST_TABLE[:1]]


@on("table")
def _table(db: Session, caller: Account, place: Place) -> Ideas:
    project = _project(db, caller, place)
    dataset = tables.find(db, project, place.table)
    about = tables.out(db, dataset, datasets.tables_of(db, project.id))
    name = _short(about["name"])
    ideas = [f"Why did {name} stop?"] if about["state"] == "stopped" else []
    newest = datasets.current(dataset, "bronze")
    if newest and (newest.detail.get("quarantine") or {}).get("rows"):
        ideas.append("Which rows of the last file were bad, and why?")
    if about["kind"] == "training" and about["rows"]:
        ideas.append("How were the training, validation and test data separated?")
    if about["sources"]:
        ideas.append(f"What is {name} made from?")
    if about["used_by"]:
        ideas.append(f"What uses {name}?")
    if about["rows"]:
        ideas.append(f"Which columns does {name} have?")
    title = f"What do you want to know about {name}?"
    return title, ideas or [f"How do I add a file to {name}?", *FIRST_TABLE[:1]]


@on("shared")
def _shared(db: Session, caller: Account, place: Place) -> Ideas:
    how = ["How do I share a report?", "What does someone see when I share a map?"]
    received = shared_with_me(db, caller)
    if not received:
        return "Nothing was shared with you yet. What do you want to know?", how
    new = ["What is new here?"] if any(one.is_new for one in received) else []
    return "What do you want to know about sharing?", [*new, "Who shared these with me?", *how]


# Models and evaluations ---------------------------------------------------------------


@on("model")
def _model(db: Session, caller: Account, place: Place) -> Ideas:
    model = find_model(db, _project(db, caller, place), place.model)
    found = latest_evaluations(db, model)
    title = f"What do you want to know about {_short(model.name)}?"
    return title, _about_model(model, found)


def _about_model(model: Model, found: list[Evaluation]) -> list[str]:
    """From what it has: versions, evaluations, or neither yet."""
    name, versions = _short(model.name), sorted(model.versions, key=lambda v: v.version)
    if not versions:
        return [f"How do I add the first version of {name}?", f"What does {name} predict?"]
    if not found:
        return [
            f"What do I need to evaluate {name}?",
            f"Which versions does {name} have, and in which stage?",
            f"How was version {versions[-1].version} of {name} trained?"
            if versions[-1].training_run
            else f"What does {name} predict?",
        ]
    ideas = _comparing(model, found)
    kpi, newest = _kpi(found[-1]), found[-1].model_version
    months = [one for one in found if newest and one.model_version_id == newest.id]
    if ideas and (year := _full_year(found)):
        ideas.append(f"Compare all the evaluations of {year} of {name}")
    elif kpi and len(months) > 1:
        ideas.append(f"How has the {kpi} of version {newest.version} of {name} moved?")
    measured = {one.model_version_id for one in found}
    production = next((v for v in versions if v.stage == "production"), None)
    if production and production.id in measured:
        ideas.append(f"Is version {production.version}, in production, still working well?")
    if never := next((v for v in reversed(versions) if v.id not in measured), None):
        ideas.append(f"What do I need to evaluate version {never.version} of {name}?")
    return [*ideas, f"What does {name} predict?"]


def _full_year(found: list[Evaluation]) -> int | None:
    """The newest year, when it has several versions and months to draw."""
    days = [(e.model_version_id, day) for e in found if (day := e.data_from or e.data_to)]
    if not days:
        return None
    year = max(day.year for _, day in days)
    here = [(version, day) for version, day in days if day.year == year]
    versions, months = {version for version, _ in here}, {day for _, day in here}
    return year if len(versions) > 1 and len(months) > 1 else None


def _comparing(model: Model, found: list[Evaluation]) -> list[str]:
    """Only when two versions were measured on the same records: otherwise there is no answer."""
    group = [one for one in rank.together(found) if one.model_version]
    if len(group) < 2:
        return []
    name, kpi = _short(model.name), _kpi(group[0])
    numbers = sorted(one.model_version.version for one in group)[-2:]
    best = [f"Which version of {name} is the best by {kpi}?"] if kpi else []
    return [*best, f"Compare versions {numbers[0]} and {numbers[1]} of {name}"]


def _kpi(evaluation: Evaluation) -> str | None:
    """The KPI to ask about: one that this evaluation really has."""
    known = {
        k["name"]: k["label"]
        for k in evaluation.report["kpis"]
        if k["value"] is not None and k["name"] not in rank.DESCRIPTIVE
    }
    return known.get(FAVOURITE) or next(iter(known.values()), None)


@on("training_runs")
def _training(db: Session, caller: Account, place: Place) -> Ideas:
    model = find_model(db, _project(db, caller, place), place.model)
    name = _short(model.name)
    title = f"What do you want to know about how {name} was trained?"
    made = sorted((v for v in model.versions if v.training_run), key=lambda v: v.version)
    if not made:
        return title, ["What is a training run?", f"Which versions does {name} have?"]
    ideas = ["Which training run gave the best results?"]
    if len(made) > 1:
        two = f"{made[-2].version} and {made[-1].version}"
        ideas.append(f"Which settings changed between versions {two}?")
    return title, [
        *ideas,
        f"Did version {made[-1].version} learn its training data by heart?",
        "What is a training run?",
    ]


# Making models ---------------------------------------------------------------

HOW_MADE = ["How is a model made in Nexus, step by step?"]


@on("system")
def _system(db: Session, caller: Account, place: Place) -> Ideas:
    project = _project(db, caller, place)
    ideas = list(HOW_MADE)
    models = list_models(project, db)
    if live := next((m for m in models if any(v.stage == "production" for v in m.versions)), None):
        ideas.append(f"Which version of {_short(live.name)} is in production?")
    if datasets.tables_of(db, project.id):
        ideas.append("Which days does each table cover?")
    return f"What do you want to know about how {_short(project.name)} works?", [
        *ideas,
        "What are bronze, silver and gold?",
    ]


@on("features")
def _features(db: Session, caller: Account, place: Place) -> Ideas:
    ideas = _about_data(db, _project(db, caller, place))
    return "What do you want to know about the data and the features?", ideas


@on("editor")
def _editor(db: Session, caller: Account, place: Place) -> Ideas:
    project = _project(db, caller, place)
    model = find_model(db, project, place.model)
    member = db.get(ProjectMember, (project.id, caller.id))
    can_edit = member is not None and member.role != "viewer"
    name = _short(model.name)
    title = f"What do you want to know about the files of {name}?"
    if workspace.of(db, model) is None:
        return title, [*HOW_MADE, "What is in the first files of a model?"]
    made = db.scalars(select(Training).where(Training.model_id == model.id)).all()
    ideas = []
    if any(one.state in trainings.MOVING for one in made):
        ideas.append(f"How is the training of {name} going?")
    if sum(one.state == "finished" for one in made) > 1:
        ideas.append(f"Which training of {name} is the best on the validation data?")
    return title, [
        *ideas,
        "What does each file do?",
        "What is the difference between training and making a version?",
        "What can Kiro see in VS Code?"
        if get_editors() and can_edit
        else "How do I go back to the files of an earlier training?",
    ]


@on("production")
def _production(db: Session, caller: Account, place: Place) -> Ideas:
    model = find_model(db, _project(db, caller, place), place.model)
    name = _short(model.name)
    title = f"What do you want to know about {name} in production?"
    live = next((v for v in model.versions if v.stage == "production"), None)
    if live is None:
        return title, [
            "What happens when a version goes to production?",
            f"Which versions does {name} have, and in which stage?",
        ]
    ideas = []
    if any(e.model_version_id == live.id for e in latest_evaluations(db, model)):
        ideas.append(f"Is version {live.version}, in production, still working well?")
    if scoring.of_model(db, model, 1):
        ideas.append(f"When were the customers of {name} scored for the last time?")
    return title, [
        *ideas,
        "How does a customer get a score?",
        "What happens when another version goes to production?",
    ]


@on("new_evaluation")
def _new_evaluation(db: Session, caller: Account, place: Place) -> Ideas:
    project = _project(db, caller, place)
    ideas = ["What must the file have?", "Which records should I use, training or test?"]
    models = [find_model(db, project, place.model)] if place.model else list_models(project, db)
    checked = [e for m in models for e in latest_evaluations(db, m) if e.report["checks"]]
    if checked:
        newest = max(checked, key=lambda e: e.id)
        ideas.append(f"Which limits did {_short(newest.name)} have to meet?")
    return "Do you need help with this evaluation?", [*ideas, "What happens after I start it?"]


@on("evaluation")
def _evaluation(db: Session, caller: Account, place: Place) -> Ideas:
    one = find_evaluation(db, _project(db, caller, place), place.evaluation)
    name = _short(one.name)
    if one.status != "succeeded":
        return f"{name} has no results. What do you want to know?", [
            "Why does this evaluation have no results?",
            "What must the file have?",
        ]
    ideas, report = [f"What do the results of {name} say, in plain words?"], one.report
    same = [
        other
        for other in latest_evaluations(db, one.model)
        if other.model_version_id != one.model_version_id
        and other.model_version
        and rank.records_of(other) == rank.records_of(one)
    ]
    if same and one.model_version:
        other = same[-1].model_version.version
        ideas.append(f"Is it better than version {other} on the same records?")
    if any(not check.get("passed", True) for check in report["checks"]):
        ideas.append("Which limit did it not meet, and by how much?")
    if report["segments"]:
        ideas.append("In which segment does it work worst?")
    elif report.get("regions"):
        ideas.append("In which states does it work worst?")
    return f"What do you want to know about {name}?", [*ideas, "Print this evaluation"]


@on("compare")
def _compare(db: Session, caller: Account, place: Place) -> Ideas:
    if not place.evaluations and place.comparison is None:
        models = list_models(_project(db, caller, place), db)
        first = [idea for m in models for idea in _comparing(m, latest_evaluations(db, m))[-1:]]
        return "What do you want to compare?", [
            *first[:2],
            "Which versions were measured on the same records?",
            "How do I choose what to compare?",
        ]
    return "What do you want to know about this comparison?", [
        "Which of these is the best?",
        "Could the difference be luck?",
        "Where do they differ the most?",
        "Print this comparison",
    ]


# Pipelines ---------------------------------------------------------------


@on("pipelines")
def _pipelines(db: Session, caller: Account, place: Place) -> Ideas:
    ideas = _about_pipelines(list_pipelines(db, caller)["pipelines"])
    return "What do you need from your pipelines?", ideas or FIRST_PIPELINE


def _about_pipelines(found: list[dict[str, Any]]) -> list[str]:
    """What needs somebody first, then what moves, what comes and what is paused."""
    ideas = []
    ended_badly = [p for p in found if p["needs_person"]]
    if ended_badly:
        ideas.append(_what_happened(ended_badly[0]))
    if len(ended_badly) > 1:
        ideas.append("Which other pipelines need a person?")
    moving = [p for p in found if p["last_run"] and p["last_run"]["state"] in show.MOVING]
    if moving:
        ideas.append(f"How is {_short(moving[0]['name'])} going?")
    if any(p["next_runs"] for p in found):
        ideas.append("What will run next, and when?")
    paused = [p for p in found if p["wanted"] != "on"]
    if paused:
        one = f"Who paused {_short(paused[0]['name'])}?"
        ideas.append(one if len(paused) == 1 else "Which pipelines are paused, and by whom?")
    if any(p["runs_total"] > 2 for p in found):
        ideas.append("Is any pipeline taking longer than usual?")
    return ideas


def _what_happened(pipeline: dict[str, Any]) -> str:
    name, last = _short(pipeline["name"]), pipeline["last_run"]
    state = last["state"] if last else ""
    if state == "failed":
        return f"Why did {name} fail?"
    return f"Why was {name} missed?" if state == "missed" else f"What is wrong with {name}?"


@on("schedules")
def _schedules(db: Session, caller: Account, place: Place) -> Ideas:
    found = list_pipelines(db, caller)["pipelines"]
    title = "What do you want to know about the schedule?"
    if not found:
        return title, FIRST_PIPELINE
    ideas = ["Did anything fail or run late this week?"]
    if any(p["next_runs"] for p in found):
        ideas = ["What will run in the next 7 days?", *ideas]
        ideas.append("Do two pipelines run at the same time?")
    if any(p["wanted"] != "on" for p in found):
        ideas.append("What will not run because it is paused?")
    return title, ideas


@on("engine")
def _engine(db: Session, caller: Account, place: Place) -> Ideas:
    state = parts.brief(db)["state"]
    if state == "off":
        return "There is no engine here. What do you want to know?", ["What is the engine for?"]
    first = "Is the engine working well?" if state == "ok" else "What is wrong with the engine?"
    return "What do you want to know about the engine?", [
        first,
        "What is it doing now?",
        "Is there a free place to run something else?",
        "What happens when every place is taken?",
    ]


@on("pipeline", "pipeline_control")
def _pipeline(db: Session, caller: Account, place: Place) -> Ideas:
    project = _project(db, caller, place)
    pipeline = find_pipeline(db, project, place.pipeline)
    found, name = show.pipeline_out(db, pipeline, ""), _short(pipeline.name)
    title = f"What do you need from {name}?"
    chosen = _find_run(db, pipeline, place.run) if place.run else None
    ideas = []
    if chosen and chosen.state == "failed":
        ideas.append(f"Why did run {chosen.number} of {name} fail?")
    elif chosen:
        ideas.append(f"What did run {chosen.number} of {name} do?")
    elif found["needs_person"]:
        ideas.append(_what_happened(found))
    changes = _changes(db, caller, project, pipeline, found)
    if place.screen == "pipeline_control":
        ideas = [*changes, *ideas]
    if found["runs_total"] > 2:
        ideas.append(f"Is {name} taking longer than usual?")
    ideas.append(f"What does each block of {name} do?")
    if place.screen == "pipeline":
        ideas = [*ideas[: MOST - 1], *changes[:1], *ideas[MOST - 1 :]]
    return title, ideas


def _changes(db, caller: Account, project: Project, pipeline: Pipeline, found: dict) -> list[str]:
    """Only on what they created: the assistant refuses the rest."""
    creators = (project.created_by, pipeline.created_by)
    if not all(ownership.is_theirs(creator, caller) for creator in creators):
        return []
    name = _short(pipeline.name)
    if found["last_run"] and found["last_run"]["state"] in show.MOVING:
        return [f"Stop the run of {name}"]
    turn = f"Pause {name}" if found["wanted"] == "on" else f"Turn on {name}"
    now = [] if found["starts_with"] == "file" else [f"Run {name} now"]
    time = [] if found["starts_with"] else [f"Change the time of {name}"]
    return [*now, *time, turn]


@on("block")
def _block(db: Session, caller: Account, place: Place) -> Ideas:
    pipeline = find_pipeline(db, _project(db, caller, place), place.pipeline)
    run = _find_run(db, pipeline, place.run)
    step = show.step_of(run, place.block)
    name = _short(step["title"])
    states = {block["id"]: block["state"] for block in show.run_detail(db, run)["blocks"]}
    has_failed = states.get(place.block) == "failed"
    first = f"Why did {name} fail?" if has_failed else f"What did {name} measure in this run?"
    return f"What do you want to know about {name}?", [
        first,
        f"What does the block {name} do?",
        f"Did {name} take longer than usual?",
        f"How did the rest of run {run.number} go?",
    ]

"""A small project of their own for each person, to try the assistant without any risk.

The assistant only changes what the person who asks created. The big sample project was created by
invented people, so there it only reads. This one is created in the name of each person: they can
ask it to save a comparison, start a run or change the time of a pipeline, and confirm it.
"""

import secrets
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from nexus_api import clock, security
from nexus_api.assistant.model import ToolCall
from nexus_api.assistant.tools import Work, tools_of, use
from nexus_api.main import app
from nexus_api.models import (
    Account,
    AccountSession,
    Chat,
    ChatMessage,
    Model,
    ModelVersion,
    Pipeline,
    Project,
    SeedProject,
)
from nexus_blocks import templates
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from nexus_seed import medallion, pipelines, seed
from nexus_seed.customers import TARGET
from nexus_seed.story import CHECKS, CUT, MODEL, PLANS, Story, file_of

NAME = "My practice project"
ABOUT = "Only yours, to try things in. The customers are invented. Ask the assistant to change it."
# The last two versions of the big sample project are versions 1 and 2 here.
VERSIONS = {1: PLANS[1], 2: PLANS[2]}
CUSTOMERS = 6_000
MONTHS = (-1, 0)
COMPARISON = "Version 2 against version 1"
PIPELINE = pipelines.Sample(
    "my-first-pipeline",
    "My first pipeline",
    "Scores the customers of each day with version 2, beside version 1. It is paused: turn it on, "
    "or start one run.",
    "0 8 * * *",
    lambda story, _: templates.scoring(2, 1, extract=pipelines.steady(story) | {"rows": 1200}),
    version=2,
    finish_by="08:30",
    days=3,
    paused_days=0,
)
QUESTION = "Which version of my practice model is the best by KS?"
ANSWER = """\
This is an example of what you can ask.

The ranking below uses the newest test records that both versions were measured on.

You can also ask me to:
- compare versions and open Compare
- print a report
- start a run of My first pipeline, or change its time. I write the change down, and nothing \
happens until you confirm it
"""


def key_of(account: Account) -> str:
    return f"practice-{account.id}"


def add(db: Session, story: Story, users: list[str] | None, say=print) -> None:
    """The practice projects that are missing. Nobody else is a member of them."""
    for account in seed.accounts_of(db, users):
        project, seeded = seed.find(db, key_of(account))
        if seeded and seeded.last_audit_id is None:  # the last seed was cut short
            seed.remove(db, key_of(account))
            project = None
        if project is None:
            _create(db, story, account)
            say(f"  '{NAME}' is created for {account.email}")


def _create(db: Session, story: Story, account: Account) -> None:
    key, token = key_of(account), secrets.token_urlsafe(32)
    digest = security.token_digest(token)
    ends = datetime.now(UTC) + timedelta(minutes=10)
    db.add(AccountSession(token_digest=digest, account_id=account.id, expires_at=ends))
    db.commit()
    try:
        with clock.pretend(datetime.now(UTC) - timedelta(minutes=5)):
            _fill(db, story, _Themselves(token), key)
    finally:  # nobody stays signed in in their name
        db.rollback()
        db.execute(delete(AccountSession).where(AccountSession.token_digest == digest))
        db.commit()
    project = db.scalar(select(Project).where(Project.key == key))
    _add_chat(db, account, project)
    db.get(SeedProject, project.id).last_audit_id = seed.last_line(db, project)
    db.commit()


class _Themselves(seed.Person):
    """The person of the account, for as long as their project is being made."""

    def __init__(self, token: str) -> None:
        self.client = TestClient(app)
        self.headers = {"Authorization": f"Bearer {token}"}


def _fill(db: Session, story: Story, person: seed.Person, key: str) -> None:
    person.call("POST", "/projects", json={"key": key, "name": NAME, "description": ABOUT})
    project = db.scalar(select(Project).where(Project.key == key))
    project.is_sample = True
    db.add(SeedProject(project_id=project.id, as_of=story.as_of))
    db.commit()
    here = f"/projects/{key}"
    person.call(
        "POST",
        f"{here}/models",
        json={
            "key": MODEL,
            "name": "Practice model",
            "model_type": "binary",
            "description": "Probability that a customer misses three payments in a row.",
        },
    )
    first = db.scalar(select(ModelVersion).join(Model).where(Model.project_id == project.id))
    first.notes = story.notes(VERSIONS[1])  # the API creates version 1 without notes
    db.commit()
    person.call("POST", f"{here}/models/{MODEL}/versions", json={"notes": story.notes(VERSIONS[2])})
    stage = f"{here}/models/{MODEL}/versions/1/stage"
    person.call("PUT", stage, json={"stage": "production"})
    ids = [_evaluate(story, person, here, back) for back in MONTHS][-1]
    settings = {"evaluations": ids, "baseline": ids[0], "charts": ["kpis", "luck", "curves"]}
    person.call("POST", f"{here}/comparisons", json={"name": COMPARISON, "settings": settings})


def _evaluate(story: Story, person: seed.Person, here: str, back: int) -> list[int]:
    month = story.last.plus(back)
    scored = story.scored(back, month).sample(CUSTOMERS, random_state=1).sort_index()
    files = {"file": (file_of(month), scored.to_csv(index=False).encode(), "text/csv")}
    upload = person.call("POST", f"{here}/uploads", files=files)
    made = []
    for version, plan in VERSIONS.items():
        result = person.call(
            "POST",
            f"{here}/evaluations",
            json={
                "name": str(month),
                "model": MODEL,
                "version": version,
                "upload_id": upload["id"],
                "columns": {"prediction": f"score_v{plan.version}", "target": TARGET},
                "options": {"threshold": CUT},
                "segments": ["card"],
                "checks": CHECKS,
                "data_from": month.first.isoformat(),
                "data_to": month.last.isoformat(),
            },
        )
        if result["status"] != "succeeded":
            raise RuntimeError(f"{month}, practice version {version}: {result['error']}")
        made.append(result["id"])
    return made


def _add_chat(db: Session, account: Account, project: Project) -> None:
    """An example chat, for someone who has none. Its ranking is calculated by Nexus."""
    if db.scalar(select(func.count()).where(Chat.account_id == account.id)):
        return
    shown = []
    rule = {"project": project.key, "model": MODEL, "versions": [1, 2], "kpi": "ks"}
    work = Work(db, account, show=lambda event: shown.append(event["card"]))
    result = use(work, ToolCall("example", "best_version", rule), tools_of("models"))
    if result.is_error:
        raise RuntimeError(f"The example chat could not be made: {result.text}")
    first, second = shown[0]["rows"]
    ks = f"{first['value']:.1%} against {second['value']:.1%}"
    step = {"asked": "", "answer": "", "state": "done", "doing": ""}
    steps = [
        step
        | {"id": "orchestrator", "agent": "orchestrator", "title": "Orchestrator"}
        | {"did": ["Giving work to the specialists"], "seconds": 6.4, "started": 0.0},
        step
        | {"id": "models-1-1", "agent": "models", "title": "Models and evaluations"}
        | {"asked": "Find the better of the two versions by KS, on the same records."}
        | {"did": ["Ranking the versions of My practice project by KS"]}
        | {"answer": f"{first['version']} is ahead by KS: {ks}."}
        | {"seconds": 3.1, "started": 1.2},
    ]
    chat = Chat(account_id=account.id, title="Example: the best version")
    chat.messages = [
        ChatMessage(who="person", text=QUESTION),
        ChatMessage(who="assistant", text=ANSWER.strip(), cards=shown, steps=steps),
    ]
    db.add(chat)
    db.commit()


def add_pipelines(db: Session, story: Story, runs: dict[int, str], say=print) -> None:
    """Their pipeline, once MLflow has the models it scores with."""
    for project, seeded, account in _all(db):
        theirs = select(Pipeline.id).where(Pipeline.project_id == project.id)
        if db.scalar(theirs.where(Pipeline.key == PIPELINE.key)):
            continue
        untouched = not seed.used_by_people(db, project, seeded)
        model = db.scalar(select(Model).where(Model.project_id == project.id, Model.key == MODEL))
        if model is None:
            continue
        for version in model.versions:
            if version.version in VERSIONS and version.training_run is None:
                version.training_run = runs.get(VERSIONS[version.version].version)
        name = account.email
        pipelines.make(db, project, model, story, PIPELINE, by=name, paused_by=name)
        if untouched:
            db.flush()
            seeded.last_audit_id = seed.last_line(db, project)
        db.commit()
        say(f"  '{PIPELINE.name}' is ready for {name}")


def add_data(db: Session, story: Story) -> None:
    """One file in each of three tables, already in gold. The training set is for them to make."""
    for project, seeded, account in _all(db):
        if medallion.has_tables(db, project):
            continue
        untouched = not seed.used_by_people(db, project, seeded)
        seed.remove_files(project.key)
        medallion.make(db, project, story.as_of, medallion.PRACTICE, by=account.email)
        if untouched:
            seeded.last_audit_id = seed.last_line(db, project)
        db.commit()


def remove(db: Session, say=print) -> None:
    """Takes away the practice projects that nobody changed, with their example chat."""
    for project, _, account in _all(db):
        example = db.scalars(select(Chat).where(Chat.account_id == account.id)).all()
        try:
            seed.remove(db, project.key)
        except seed.Refused:
            say(f"  '{NAME}' of {account.email} was used, so it was kept.")
            continue
        for chat in example:
            if len(chat.messages) == 2 and chat.messages[0].text == QUESTION:
                db.delete(chat)
        db.commit()


def _all(db: Session) -> list[tuple[Project, SeedProject, Account]]:
    accounts = {key_of(account): account for account in db.scalars(select(Account))}
    rows = db.execute(
        select(Project, SeedProject)
        .join(SeedProject, SeedProject.project_id == Project.id)
        .where(Project.key.in_(accounts))
        .order_by(Project.id)
    ).all()
    return [(project, seeded, accounts[project.key]) for project, seeded in rows]

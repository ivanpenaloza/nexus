"""Writes the sample project through the API itself, signed in as invented people."""

import shutil
from datetime import UTC, date, datetime, timedelta

from fastapi.testclient import TestClient
from nexus_api import clock, installation, security, storage
from nexus_api.config import get_settings
from nexus_api.emails import SAMPLE_DOMAIN
from nexus_api.main import app
from nexus_api.making.scoring import NEXUS
from nexus_api.models import (
    Account,
    AuditRecord,
    BlockRun,
    Dataset,
    DatasetVersion,
    Evaluation,
    Model,
    ModelVersion,
    PastJob,
    Pipeline,
    PipelineRun,
    PipelineVersion,
    ProductionRequest,
    Project,
    ProjectMember,
    ProjectTool,
    SavedComparison,
    Scoring,
    SeedProject,
    Share,
    SharePerson,
    Training,
    Upload,
    WaitingTrainingSet,
    Workspace,
    WorkspaceCopy,
    WorkspaceFile,
)
from nexus_blocks import lake
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from nexus_seed.customers import TARGET
from nexus_seed.story import (
    CHECKS,
    COMPARISONS,
    CUT,
    MAPS,
    MODEL,
    PLANS,
    PROJECT,
    Story,
    at,
    file_of,
)

OWNER, TRAINER, EVALUATOR, VIEWER = (
    f"{name}@{SAMPLE_DOMAIN}" for name in ("lucia", "diego", "marta", "raul")
)
MLFLOW = "MLflow"  # who adds the versions that Nexus finds there
# What Nexus does by itself, and only looking, is not working in a project.
NOBODY = ("Schedule", MLFLOW, NEXUS)
LOOKING = ("records.opened", "customer.scored", "code.vscode-opened")
PEOPLE = {OWNER: "owner", TRAINER: "editor", EVALUATOR: "editor", VIEWER: "viewer"}


class Refused(Exception):
    """The seed must not go on; the text says why."""


def confirm_place(db: Session, profile: str) -> None:
    """Sample data only goes where it was announced, and never to production."""
    environment = get_settings().environment
    if profile not in ("local", "dev"):
        raise Refused(f"There is no sample data for '{profile}'.")
    if environment != profile:
        raise Refused(f"You asked for '{profile}', but this Nexus is '{environment}'.")
    installation.confirm(db)


class Person:
    """An invented person calling the API as anyone else would."""

    def __init__(self, client: TestClient, email: str, password: str) -> None:
        self.client = client
        answer = client.post("/api/accounts/log-in", json={"email": email, "password": password})
        answer.raise_for_status()
        self.headers = {"Authorization": f"Bearer {answer.json()['token']}"}

    def call(self, method: str, path: str, **content) -> dict:
        answer = self.client.request(method, f"/api{path}", headers=self.headers, **content)
        if answer.is_error:
            raise RuntimeError(f"{method} {path}: {answer.status_code} {answer.text}")
        return answer.json()


def add_people(db: Session, password: str) -> None:
    """The invented people; their password follows the one in the settings."""
    for email in PEOPLE:
        account = db.scalar(select(Account).where(Account.email == email))
        if account is None:
            account = Account(email=email, password_hash="", is_sample=True)
            db.add(account)
        elif not account.is_sample:
            raise Refused(f"'{email}' is the account of a real person.")
        if not security.verify_password(password, account.password_hash):
            account.password_hash = security.hash_password(
                password, get_settings().password_iterations
            )
    db.commit()


def find(db: Session, key: str = PROJECT) -> tuple[Project | None, SeedProject | None]:
    project = db.scalar(select(Project).where(Project.key == key))
    seeded = db.get(SeedProject, project.id) if project else None
    if project and seeded is None:
        raise Refused(f"A person created a project called '{key}'. It was not touched.")
    return project, seeded


def last_line(db: Session, project: Project) -> int:
    """The last change by a person."""
    lines = select(func.max(AuditRecord.id)).where(
        AuditRecord.project_id == project.id,
        AuditRecord.action.not_in(LOOKING),
        AuditRecord.user_name.not_in(NOBODY),
    )
    return db.scalar(lines) or 0


def used_by_people(db: Session, project: Project, seeded: SeedProject) -> bool:
    finished = seeded.last_audit_id is not None
    return finished and last_line(db, project) > seeded.last_audit_id


def remove(db: Session, key: str = PROJECT) -> bool:
    """Delete a sample project, unless a person has changed something in it."""
    project, seeded = find(db, key)
    if project is None:
        return False
    if used_by_people(db, project, seeded):
        raise Refused("Someone has worked in the sample project, so it was not removed.")
    models = select(Model.id).where(Model.project_id == project.id)
    pipelines = select(Pipeline.id).where(Pipeline.project_id == project.id)
    versions = select(PipelineVersion.id).where(PipelineVersion.pipeline_id.in_(pipelines))
    runs = select(PipelineRun.id).where(PipelineRun.pipeline_id.in_(pipelines))
    datasets = select(Dataset.id).where(Dataset.project_id == project.id)
    shares = select(Share.id).where(Share.project_id == project.id)
    made = select(ModelVersion.id).where(ModelVersion.model_id.in_(models))
    spaces = select(Workspace.id).where(Workspace.model_id.in_(models))
    folders = [f"nexus-d{number:06d}*" for number in db.scalars(versions)]
    for table, condition in (
        (AuditRecord, AuditRecord.project_id == project.id),
        (SharePerson, SharePerson.share_id.in_(shares)),
        (Share, Share.project_id == project.id),
        (SavedComparison, SavedComparison.project_id == project.id),
        (ProductionRequest, ProductionRequest.version_id.in_(made)),
        (Scoring, Scoring.version_id.in_(made)),
        (Training, Training.model_id.in_(models)),
        (WorkspaceCopy, WorkspaceCopy.workspace_id.in_(spaces)),
        (WorkspaceFile, WorkspaceFile.workspace_id.in_(spaces)),
        (Workspace, Workspace.model_id.in_(models)),
        (WaitingTrainingSet, WaitingTrainingSet.model_id.in_(models)),
        (DatasetVersion, DatasetVersion.dataset_id.in_(datasets)),
        (Dataset, Dataset.project_id == project.id),
        (BlockRun, BlockRun.run_id.in_(runs)),
        (PipelineRun, PipelineRun.pipeline_id.in_(pipelines)),
        (PastJob, PastJob.pipeline_id.in_(pipelines)),
        (PipelineVersion, PipelineVersion.pipeline_id.in_(pipelines)),
        (Pipeline, Pipeline.project_id == project.id),
        (Evaluation, Evaluation.project_id == project.id),
        (Upload, Upload.project_id == project.id),
        (ModelVersion, ModelVersion.model_id.in_(models)),
        (Model, Model.project_id == project.id),
        (ProjectMember, ProjectMember.project_id == project.id),
        (ProjectTool, ProjectTool.project_id == project.id),
        (SeedProject, SeedProject.project_id == project.id),
        (Project, Project.id == project.id),
    ):
        db.execute(delete(table).where(condition).execution_options(synchronize_session=False))
    db.commit()
    db.expire_all()
    shutil.rmtree(storage.folder() / key, ignore_errors=True)
    for pattern in folders:
        for place in ("runs", f"{lake.bucket('ml')}/runs"):
            for folder in (storage.folder() / place).glob(pattern):
                shutil.rmtree(folder, ignore_errors=True)
    remove_files(key)
    return True


def remove_files(key: str) -> None:
    """The tables of a project, in every level."""
    for place in lake.places_of(key):
        shutil.rmtree(storage.folder() / place, ignore_errors=True)


def create(db: Session, password: str, as_of: date, say=print) -> None:
    """The whole project, each step on the day it would have happened."""
    client = TestClient(app)
    owner, trainer, evaluator = (
        Person(client, user, password) for user in (OWNER, TRAINER, EVALUATOR)
    )
    story = Story(as_of)
    started = story.trained_at(PLANS[0]) - timedelta(days=7)

    with clock.pretend(started):
        owner.call(
            "POST",
            "/projects",
            json={
                "key": PROJECT,
                "name": "Credit card default",
                "description": "Who will miss their card payments in the next 90 days? "
                "The customers are invented; the models are really trained with XGBoost.",
            },
        )
        project = db.scalar(select(Project).where(Project.key == PROJECT))
        project.is_sample = True
        db.add(SeedProject(project_id=project.id, as_of=as_of))
        db.commit()
        for email, role in PEOPLE.items():
            if email != OWNER:
                body = {"email": email, "role": role}
                owner.call("PUT", f"/projects/{PROJECT}/members", json=body)

    # Everything that happens, in order of time.
    steps = [(story.trained_at(plan), _add_version, plan) for plan in PLANS]
    steps.append((story.trained_at(PLANS[0]) + timedelta(days=4), _to_production, PLANS[0]))
    for back, month in story.months():
        steps.append((at(month.known_on, 17), _evaluate, (back, month)))
        for plan in PLANS:
            if plan.production_after == back:
                steps.append((at(month.known_on, 20), _to_production, plan))
    last = max(when for when, _, _ in steps)
    steps += [(last + timedelta(minutes=n), _add_map, m) for n, m in enumerate(MAPS, 1)]
    now = datetime.now(UTC)
    for when, step, what in sorted(steps, key=lambda s: s[0]):
        with clock.pretend(min(when, now)):
            say(f"  {when:%d %b %Y}  {step(db, story, owner, trainer, evaluator, what)}")


def _add_version(db, story, _owner, trainer, _evaluator, plan) -> str:
    notes = story.notes(plan)
    models = f"/projects/{PROJECT}/models"
    if plan.version == 1:
        body = {
            "key": MODEL,
            "name": "Card default",
            "model_type": "binary",
            "description": "Probability that a customer misses three payments in a row.",
        }
        trainer.call("POST", models, json=body)
        first = db.scalar(
            select(ModelVersion).join(Model).join(Project).where(Project.key == PROJECT)
        )
        first.notes = notes  # the API creates version 1 with the model, without notes
        db.commit()
    else:
        trainer.call("POST", f"{models}/{MODEL}/versions", json={"notes": notes})
    return f"version {plan.version}: {notes}"


def _to_production(_db, _story, owner, _trainer, _evaluator, plan) -> str:
    path = f"/projects/{PROJECT}/models/{MODEL}/versions/{plan.version}/stage"
    owner.call("PUT", path, json={"stage": "production"})
    return f"version {plan.version} goes to production"


def _add_map(_db, _story, _owner, _trainer, evaluator, what) -> str:
    evaluator.call("POST", f"/projects/{PROJECT}/tools", json=what)
    return f"the map '{what['name']}' is added"


def _evaluate(_db, story, _owner, _trainer, evaluator, what) -> str:
    back, month = what
    content = story.scored(back, month).to_csv(index=False).encode()
    upload = evaluator.call(
        "POST",
        f"/projects/{PROJECT}/uploads",
        files={"file": (file_of(month), content, "text/csv")},
    )
    said = []
    for plan in story.evaluated(back):
        result = evaluator.call(
            "POST",
            f"/projects/{PROJECT}/evaluations",
            json={
                "name": str(month),
                "model": MODEL,
                "version": plan.version,
                "upload_id": upload["id"],
                "columns": {
                    "prediction": f"score_v{plan.version}",
                    "target": TARGET,
                    "id": "account_id",
                    "region": "state_code",
                    "latitude": "latitude",
                    "longitude": "longitude",
                },
                "options": {"threshold": CUT},
                "segments": ["state", "card"],
                "checks": CHECKS,
                "data_from": month.first.isoformat(),
                "data_to": month.last.isoformat(),
            },
        )
        if result["status"] != "succeeded":
            raise RuntimeError(f"{month}, version {plan.version}: {result['error']}")
        said.append(f"version {plan.version}")
    return f"{month} evaluated with " + " and ".join(said)


def link_runs(db: Session, runs: dict[int, str]) -> None:
    """Write down which training run made each version, where a person did not.

    The Nexus that is running can find those runs in MLflow first, and add them as new versions.
    Those are taken away: they are the ones of the sample.
    """
    model = select(Model.id).join(Project).where(Project.key == PROJECT, Model.key == MODEL)
    found_first = (
        ModelVersion.model_id.in_(model),
        ModelVersion.created_by == MLFLOW,
        ModelVersion.training_run.in_(list(runs.values())),
        ModelVersion.version.not_in([plan.version for plan in PLANS]),
        ModelVersion.id.not_in(
            select(Evaluation.model_version_id).where(Evaluation.model_version_id.is_not(None))
        ),
    )
    db.execute(delete(ModelVersion).where(*found_first))
    versions = db.scalars(
        select(ModelVersion)
        .join(Model)
        .join(Project)
        .where(Project.key == PROJECT, Model.key == MODEL, ModelVersion.training_run.is_(None))
    )
    ours = {plan.version for plan in PLANS}
    for version in versions:
        if version.version in ours:
            version.training_run = runs.get(version.version)
    db.commit()


def add_comparisons(db: Session, password: str) -> list[str]:
    """Save the sample comparisons, once: what people remove afterwards stays removed."""
    project, seeded = find(db)
    saved = AuditRecord.action == "comparison.saved"
    if db.scalar(select(AuditRecord.id).where(AuditRecord.project_id == project.id, saved)):
        return []
    untouched = not used_by_people(db, project, seeded)
    story = Story(seeded.as_of)
    months = dict(story.months())
    evaluator = Person(TestClient(app), EVALUATOR, password)
    evaluations = {
        (e["version"], e["name"]): e["id"]
        for e in reversed(evaluator.call("GET", f"/projects/{PROJECT}/evaluations"))
    }
    for sample in reversed(COMPARISONS):  # the list shows the newest first
        ids = [evaluations[version, str(months[back])] for version, back in sample["evaluations"]]
        settings = {"evaluations": ids, "baseline": ids[0], "charts": sample["charts"]}
        body = {"name": sample["name"], "settings": settings}
        evaluator.call("POST", f"/projects/{PROJECT}/comparisons", json=body)
    if untouched and seeded.last_audit_id is not None:
        seeded.last_audit_id = last_line(db, project)
        db.commit()
    return [sample["name"] for sample in COMPARISONS]


def accounts_of(db: Session, users: list[str] | None) -> list[Account]:
    """The accounts of real people; ``None`` means all of them."""
    accounts = db.scalars(
        select(Account).where(Account.is_sample.is_(False)).order_by(Account.id)
    ).all()
    if users is None:
        return list(accounts)
    wanted = {user.lower() for user in users}
    unknown = wanted - {a.email for a in accounts}
    if unknown:
        raise Refused("There is no account called " + ", ".join(sorted(unknown)) + ".")
    return [a for a in accounts if a.email in wanted]


def add_owners(db: Session, users: list[str] | None, password: str) -> list[str]:
    """Make people owners of the sample project; ``None`` means everyone with an account."""
    project, seeded = find(db)
    untouched = not used_by_people(db, project, seeded)
    accounts = accounts_of(db, users)
    new = [a.email for a in accounts if db.get(ProjectMember, (project.id, a.id)) is None]
    if new:
        owner = Person(TestClient(app), OWNER, password)
        for email in new:
            body = {"email": email, "role": "owner"}
            owner.call("PUT", f"/projects/{PROJECT}/members", json=body)
    if untouched:
        seeded.last_audit_id = last_line(db, project)
        db.commit()
    return new


def add_shares(db: Session, users: list[str] | None, password: str) -> list[str]:
    """Share a report, a comparison and a map with each person, once: what is removed afterwards
    stays removed. The seed has no mail, so nobody gets a message."""
    project, seeded = find(db)
    untouched = not used_by_people(db, project, seeded)
    added = select(AuditRecord.detail).where(
        AuditRecord.project_id == project.id, AuditRecord.action == "share.person-added"
    )
    before = {detail.get("email") for detail in db.scalars(added)}
    emails = [VIEWER, *(account.email for account in accounts_of(db, users))]
    new = [email for email in emails if email not in before]
    if not new:
        return []
    owner, here = Person(TestClient(app), OWNER, password), f"/projects/{PROJECT}"
    newest = owner.call("GET", f"{here}/evaluations")[0]
    comparisons = owner.call("GET", f"{here}/comparisons")
    country = next(t for t in owner.call("GET", f"{here}/tools") if t["kind"] == "country_map")
    things = [{"kind": "map", "id": country["id"], "model": MODEL}]
    things += [{"kind": "comparison", "id": one["id"]} for one in comparisons[:1]]
    things.append({"kind": "evaluation", "id": newest["id"]})
    for thing in things:  # the list shows the newest first
        number = owner.call("POST", f"{here}/shares", json=thing)["number"]
        for email in new:
            owner.call("POST", f"{here}/shares/{number}/people", json={"email": email})
    if untouched and seeded.last_audit_id is not None:
        seeded.last_audit_id = last_line(db, project)
        db.commit()
    return new


def seed(
    db: Session,
    *,
    password: str,
    users: list[str] | None = None,
    as_of: date | None = None,
    say=print,
) -> date:
    """Create what is missing and return the day the story ends.

    Call ``confirm_place`` first.
    """
    add_people(db, password)
    _, seeded = find(db)
    if seeded and seeded.last_audit_id is None:  # the last seed was cut short
        remove(db)
        seeded = None
    if seeded is None:
        say("Creating the project 'Credit card default':")
        create(db, password, as_of or datetime.now(UTC).date(), say)
    else:
        say("The project 'Credit card default' is already there.")
    for name in add_comparisons(db, password):
        say(f"  the comparison '{name}' is saved")
    new = add_owners(db, users, password)
    if new:
        say("Added to the project: " + ", ".join(new))
    shown = [email for email in add_shares(db, users, password) if email != VIEWER]
    if shown:
        say("A report, a comparison and a map were shared with: " + ", ".join(shown))
    return find(db)[1].as_of

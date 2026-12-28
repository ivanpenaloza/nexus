"""Rules that live in the database itself, on a real Postgres."""

import io
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pgserver
import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from nexus_blocks import files
from nexus_blocks.definition import run_pipeline
from nexus_blocks.rules import Rules
from sqlalchemy import delete, select, text
from sqlalchemy.exc import DBAPIError

from nexus_api import config, db, installation, tables
from nexus_api.assistant import chats, proposals
from nexus_api.db import Base
from nexus_api.main import app
from nexus_api.making import checks, loop, recipe, training_sets, trainings, workspace
from nexus_api.models import (
    Account,
    AssistantDay,
    BlockRun,
    Chat,
    ChatProposal,
    Dataset,
    DatasetVersion,
    Model,
    ModelVersion,
    Pipeline,
    PipelineRun,
    PipelineVersion,
    Project,
    ProjectMember,
    ProjectTool,
    SavedComparison,
    Share,
    SharePerson,
    Training,
    Workspace,
    WorkspaceFile,
)
from nexus_api.pipelines import actions, collect, publish, show, sync
from nexus_api.routers import registry
from nexus_api.schemas import StageIn
from tests.conftest import Person


@pytest.fixture(scope="module")
def server():
    # Not in pytest's own folder: as root, Postgres runs as another user, and pytest keeps
    # closing that folder to everyone else.
    folder = tempfile.mkdtemp(prefix="nexus-postgres-")
    server = pgserver.get_server(folder, cleanup_mode="delete")
    yield server
    server.cleanup()


@pytest.fixture
def start(server, monkeypatch, request):
    """An empty migrated database, started as one environment (or never started)."""
    name = f"t{abs(hash(request.node.name))}"
    server.psql(f"CREATE DATABASE {name}")
    address = server.get_uri(name).replace("postgresql://", "postgresql+psycopg://")
    monkeypatch.setenv("NEXUS_DATABASE_URL", address)

    def clear():
        for cached in (config.get_settings, db.get_engine, db._session_factory):
            cached.cache_clear()

    def _start(environment=None):
        if environment:
            monkeypatch.setenv("NEXUS_ENVIRONMENT", environment)
        clear()
        command.upgrade(Config("alembic.ini"), "head")
        session = db.new_session()
        request.addfinalizer(session.close)
        if environment:
            installation.confirm(session)
        return session

    yield _start
    db.get_engine().dispose()
    clear()


def sample(**changes):
    return Project(
        **{"key": "demo", "name": "Demo", "created_by": "seed", "is_sample": True} | changes
    )


@pytest.mark.parametrize("environment", [None, "production"])
def test_a_sample_project_is_refused(start, environment):
    session = start(environment)
    session.add(sample())
    with pytest.raises(DBAPIError, match="sample data is not allowed"):
        session.commit()
    session.rollback()

    session.add(sample(key="real", is_sample=False))
    session.commit()
    with pytest.raises(DBAPIError, match="sample data is not allowed"):
        session.execute(text("UPDATE projects SET is_sample = true"))


@pytest.mark.parametrize("environment", ["local", "dev"])
def test_a_sample_project_is_accepted(start, environment):
    session = start(environment)
    session.add(sample())
    session.commit()


@pytest.mark.parametrize(
    "change",
    [
        "UPDATE installation SET environment = 'local'",
        "DELETE FROM installation",
        "TRUNCATE installation",
    ],
)
def test_the_installation_never_changes(start, change):
    session = start("production")
    with pytest.raises(DBAPIError, match="never changes"):
        session.execute(text(change))


def test_migrations_match_the_code_and_can_go_back(start):
    session = start("local")
    assert compare_metadata(MigrationContext.configure(session.connection()), Base.metadata) == []
    session.close()
    command.downgrade(Config("alembic.ini"), "base")


def test_accounts_without_an_email_go_and_what_they_made_stays(start):
    start().close()
    alembic = Config("alembic.ini")
    command.downgrade(alembic, "0007")
    with db.get_engine().begin() as own:
        own.execute(
            text(
                "INSERT INTO accounts (id, user_key, user_name, password_hash, is_sample, "
                "created_at) VALUES (1, 'ada', 'Ada', 'x', false, now())"
            )
        )
        own.execute(
            text(
                "INSERT INTO projects (id, key, name, description, created_by, is_sample, "
                "created_at) VALUES (1, 'risk', 'Risk', '', 'Ada', false, now())"
            )
        )
        own.execute(text("INSERT INTO project_members VALUES (1, 1, 'owner')"))
    command.upgrade(alembic, "head")
    with db.new_session() as session:
        assert session.scalars(select(Account)).all() == []
        assert session.scalars(select(ProjectMember)).all() == []
        assert session.scalar(select(Project)).created_by == "Ada"


def test_a_share_goes_with_the_thing_that_was_shared(start):
    """The database does it, so that a link never points to something that is gone."""
    session = start("local")
    project = Project(key="cards", name="Cards", created_by="ada@bank.com")
    session.add(project)
    session.flush()
    here = {"project_id": project.id, "created_by": "ada@bank.com"}
    comparison = SavedComparison(name="July", settings={"evaluations": [1, 2]}, **here)
    tool = ProjectTool(kind="country_map", name="Map", settings={}, **here)
    session.add_all([comparison, tool])
    session.flush()
    for kind, thing in (("comparison", comparison), ("map", tool)):
        column = {"comparison": "comparison_id", "map": "tool_id"}[kind]
        shared = {"kind": kind, "what": f"{kind}:{thing.id}", column: thing.id}
        share = Share(key=f"key-of-{kind}", **shared, **here)
        share.people = [SharePerson(email="leo@bank.com", added_by="ada@bank.com")]
        session.add(share)
    session.commit()
    gone = {"comparison": SavedComparison, "map": ProjectTool}
    for kind, left in (("comparison", ["map"]), ("map", [])):
        session.execute(delete(gone[kind]))
        session.commit()
        assert list(session.scalars(select(Share.kind))) == left
        assert len(session.scalars(select(SharePerson.email)).all()) == len(left)


def together(*calls) -> list[int]:
    """Makes all these requests at the same moment. Returns their codes, in the same order."""
    ready = threading.Barrier(len(calls))

    def one(call):
        ready.wait()
        return call().status_code

    with ThreadPoolExecutor(len(calls)) as threads:
        return list(threads.map(one, calls))


def test_two_changes_to_a_share_at_the_same_moment_do_not_fail(start, monkeypatch):
    monkeypatch.setenv("NEXUS_EMAIL_DOMAINS", "bank.com")
    monkeypatch.setenv("NEXUS_PASSWORD_ITERATIONS", "1000")
    start("local")
    with TestClient(app) as client:
        ada = Person(client, "ada")
        ada.post("/projects", json={"key": "cards", "name": "Cards"})
        shares, body = "/projects/cards/shares", {"kind": "project"}
        leo = body | {"email": "leo@bank.com"}

        codes = together(*[lambda: ada.post(shares, json=leo)] * 4)
        assert sorted(codes) == [200, 200, 200, 201]
        [share] = ada.get(shares).json()["shares"]
        assert [person["email"] for person in share["people"]] == ["leo@bank.com"]

        mine = f"{shares}/{share['number']}"
        eva = {"email": "eva@bank.com"}
        added, stopped = together(
            lambda: ada.post(f"{mine}/people", json=eva), lambda: ada.delete(mine)
        )
        assert added in (200, 404) and stopped == 204


def test_a_number_too_large_for_the_database_is_like_any_that_is_not_shared(start, monkeypatch):
    monkeypatch.setenv("NEXUS_EMAIL_DOMAINS", "bank.com")
    monkeypatch.setenv("NEXUS_PASSWORD_ITERATIONS", "1000")
    start("local")
    huge = 99999999999999
    with TestClient(app) as client:
        ada = Person(client, "ada")
        ada.post("/projects", json={"key": "cards", "name": "Cards"})
        shares = "/projects/cards/shares"
        made = ada.post(shares, json={"kind": "project", "is_open": True}).json()
        for path in (
            f"/evaluations/{huge}",
            f"/comparisons/{huge}",
            f"/tools/{huge}/areas?evaluation={huge}",
            f"/evaluations/{huge}/municipalities?state=09",
        ):
            seen = client.get(f"/api/shared{path}", headers={"X-Nexus-Link": made["key"]})
            assert seen.status_code == 404, path
        assert ada.patch(f"{shares}/{huge}", json={"is_open": True}).status_code == 404
        assert ada.post(shares, json={"kind": "evaluation", "id": huge}).status_code == 422


def test_two_people_asking_for_the_same_past_days_run_them_once(start, monkeypatch):
    session = start()
    pipeline = Pipeline(
        project=sample(is_sample=False), key="daily", name="Daily", created_by="ada"
    )
    pipeline.versions.append(
        PipelineVersion(number=1, definition={}, mode="manual", timezone="UTC", created_by="ada")
    )
    session.add(pipeline)
    session.commit()
    first, last = date(2026, 11, 2), date(2026, 11, 4)
    choose = actions.past_days

    def slowly(*asked):
        found = choose(*asked)
        time.sleep(0.4)  # the other one arrives now
        return found

    monkeypatch.setattr(actions, "past_days", slowly)
    refused = []

    def ask():
        with db.new_session() as own:
            try:
                actions.run_past_days(own, own.get(Pipeline, 1), first, last, "empty", "ada")
            except Exception as no:  # noqa: BLE001
                refused.append(no)

    both = [threading.Thread(target=ask) for _ in range(2)]
    for one in both:
        one.start()
    for one in both:
        one.join()
    assert len(session.scalars(select(PipelineRun.id)).all()) == 3
    assert [no.status_code for no in refused] == [409]


def _with_gold(session, monkeypatch, tmp_path):
    """Two tables that a third one joins, still without files."""
    monkeypatch.setenv("NEXUS_STORAGE_URL", f"file://{tmp_path}")
    monkeypatch.setenv("NEXUS_ID_KEY", "k" * 48)
    project = sample(is_sample=False)
    session.add(project)
    names = {"customer": "id", "day": "day", "use": "number"}
    columns = [{"name": name, "kind": kind} for name, kind in names.items()]
    rules = Rules(columns=columns, key=["customer", "day"], day="day")
    for name in ("Accounts", "Bureau"):
        tables.create(session, project, name, "", rules, "ada")
        session.flush()
    joined = {"base": "accounts", "tables": [{"table": "bureau"}]}
    tables.create_shared(session, project, "Features", "", joined, "ada")
    session.commit()


def _upload(table: str, use: int) -> None:
    content = f"customer,day,use\n001,2026-01-31,{use}\n002,2026-01-31,2\n".encode()
    with db.new_session() as own:
        dataset = own.scalar(select(Dataset).where(Dataset.key == table))
        tables.upload(own, dataset, io.BytesIO(content), "a.csv", "ada")
        own.commit()


def test_two_people_uploading_at_once_get_two_versions(start, monkeypatch, tmp_path):
    session = start()
    _with_gold(session, monkeypatch, tmp_path)
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda use: _upload("accounts", use), range(4)))
    found = session.execute(select(DatasetVersion.number, DatasetVersion.run_id)).all()
    assert sorted(number for number, _ in found) == [1, 2, 3, 4]
    assert len({run for _, run in found}) == 4


def _end(run_id: int, before_collecting=lambda: None) -> None:
    """A run that cleans a file, to its end."""
    with db.new_session() as own:
        run = own.get(PipelineRun, run_id)
        ended = run_pipeline(
            run.version.definition,
            pipeline=publish.about(run.version),
            models={},
            dag_id=run.engine_id,
            run_id=f"sample-{run.number}",
            as_of=run.as_of,
            settings=run.settings,
        )
        assert ended == {"clean": 0}
        result = files.read_json(f"{show.folder_of(run)}/clean/result.json")
        run.blocks.append(BlockRun(block="clean", attempt=1, state="succeeded", result=result))
        run.state = "succeeded"
        own.flush()
        before_collecting()
        collect.collect(own, run)
        own.commit()


def test_a_table_of_gold_made_while_its_last_file_ends_is_not_left_empty(
    start, monkeypatch, tmp_path
):
    session = start()
    _with_gold(session, monkeypatch, tmp_path)
    _upload("accounts", 1)
    _upload("bureau", 1)
    _end(1)
    is_made = threading.Event()

    def make():
        with db.new_session() as own:
            project = own.scalar(select(Project))
            joined = {"base": "accounts", "tables": [{"table": "bureau"}]}
            tables.create_shared(own, project, "Others", "", joined, "ada")
            is_made.set()
            time.sleep(0.5)  # the file ends now, and does not see this table yet
            own.commit()

    with ThreadPoolExecutor(2) as pool:
        both = [pool.submit(make), pool.submit(_end, 2, is_made.wait)]
        for one in both:
            one.result()
    joins = select(Pipeline.name).join(PipelineRun).where(PipelineRun.id > 2)
    assert sorted(session.scalars(joins)) == ["Make Features", "Make Others"]


def test_two_files_that_end_at_once_start_one_run_with_both(start, monkeypatch, tmp_path):
    """Each one sees what the other left, so gold is never made from half of the news."""
    session = start()
    _with_gold(session, monkeypatch, tmp_path)
    _upload("accounts", 1)
    _upload("bureau", 1)
    together = threading.Barrier(2)
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(lambda run: _end(run, together.wait), (1, 2)))
    (started,) = session.scalars(select(PipelineRun).where(PipelineRun.id > 2)).all()
    assert started.settings == {"join": {"versions": {"accounts": 1, "bureau": 1}}}


def test_the_loop_takes_its_lock_again_when_postgres_closed_the_connection(start):
    session = start()
    with db.get_engine().connect() as lock:
        assert sync._is_mine(lock)
        with db.get_engine().connect() as other:
            assert not sync._is_mine(other)
        mine = "SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory'"
        session.execute(text(mine))
        with pytest.raises(DBAPIError):
            sync._is_mine(lock)
    with db.get_engine().connect() as lock:
        assert sync._is_mine(lock)


# Making models ----------------------------------------------------------------


@pytest.fixture
def model(start, monkeypatch, tmp_path):
    """A model with its files and a training set, which is not opened here."""
    monkeypatch.setenv("NEXUS_STORAGE_URL", f"file://{tmp_path}/data")
    session = start()
    person(session)
    project = sample(is_sample=False)
    session.add(project)
    session.flush()
    made = Model(
        project_id=project.id, key="churn", name="Churn", model_type="binary", created_by="ada"
    )
    table = Dataset(project=project, key="t", name="T", folder="t", kind="training")
    table.created_by = "ada"
    empty = {"address": "x", "fingerprint": "x", "size_bytes": 1, "rows": 1, "columns": []}
    table.versions.append(DatasetVersion(layer="training", number=1, created_by="ada", **empty))
    session.add_all([made, table])
    session.flush()
    first = {"nexus.yaml": "train: train.py", "train.py": "x = 1", "README.md": "Hello"}
    first |= {recipe.PREDICT: "x = 1"}
    space = Workspace(model_id=made.id, folders=[], changes=len(first), created_by="ada")
    space.files = [
        WorkspaceFile(path=path, text=text, version=number, changed_by="ada")
        for number, (path, text) in enumerate(first.items(), 1)
    ]
    session.add(space)
    session.commit()

    def ready(own, _model, files):
        found = own.scalar(select(DatasetVersion))
        return recipe.read(files, "binary"), found, []

    monkeypatch.setattr(workspace, "ready", ready)
    monkeypatch.setattr(training_sets, "opened", lambda _: None)
    monkeypatch.setattr(training_sets, "used", lambda *_: {})
    monkeypatch.setattr(checks, "of_files", lambda *_: [])  # they pass
    return session


def _here(own):
    return own.scalar(select(Project)), own.scalar(select(Model))


def test_train_pressed_many_times_at_once_trains_once(model):
    def press(own, caller):
        trainings.start(own, *_here(own), caller.email, None)
        own.commit()

    assert at_once(press, 4) == [409] * 3
    assert model.execute(select(Training.number, Training.state)).all() == [(1, "waiting")]


def test_two_owners_at_once_leave_one_version_in_production(model):
    about = {"model_id": model.scalar(select(Model.id)), "created_by": "ada", "notes": ""}
    model.add_all([ModelVersion(version=number, **about) for number in (1, 2, 3, 4)])
    model.commit()
    waiting = [1, 2, 3, 4]

    def move(own, caller):
        project, _ = _here(own)
        body = StageIn(stage="production")
        registry.set_stage("churn", waiting.pop(), body, project, own, caller)

    assert at_once(move, 4) == []
    stages = model.scalars(select(ModelVersion.stage).order_by(ModelVersion.stage)).all()
    assert stages == ["production", "retired", "retired", "retired"]


def test_two_people_who_save_a_file_at_once_lose_nothing(model):
    before = model.scalar(select(WorkspaceFile).where(WorkspaceFile.path == "README.md")).version

    def save(own, caller):
        text = f"written by {id(own)}"
        workspace.save(own, *_here(own), "README.md", text, before, caller.email)
        own.commit()

    assert at_once(save, 4) == [409] * 3

    def add(own, caller):
        workspace.save(own, *_here(own), f"{id(own)}.py", "x = 1", None, caller.email)
        own.commit()

    assert at_once(add, 4) == []
    versions = model.scalars(select(WorkspaceFile.version)).all()
    assert len(versions) == len(set(versions))  # an old copy of a file is always recognised


def test_the_loop_of_the_trainings_does_not_wait_for_that_of_the_pipelines(start):
    start()
    with db.get_engine().connect() as one, db.get_engine().connect() as other:
        assert sync.is_mine(one, sync.ONLY_ONE)
        assert sync.is_mine(other, loop.ONLY_ONE)
        assert not sync.is_mine(one, loop.ONLY_ONE)


# The assistant ----------------------------------------------------------------


def at_once(call, times: int = 2) -> list[int]:
    """Does something several times at the same moment. Returns the codes of what was refused."""
    ready, refused = threading.Barrier(times), []

    def one():
        with db.new_session() as own:
            caller = own.scalar(select(Account))
            ready.wait()
            try:
                call(own, caller)
            except Exception as no:  # noqa: BLE001
                refused.append(getattr(no, "status_code", repr(no)))

    all_of_them = [threading.Thread(target=one) for _ in range(times)]
    for each in all_of_them:
        each.start()
    for each in all_of_them:
        each.join(timeout=30)
    return refused


def person(session) -> Account:
    ada = Account(email="ada@bank.com", password_hash="x")
    session.add(ada)
    session.commit()
    return ada


def test_two_tabs_cannot_make_the_eleventh_chat(start):
    session = start()
    ada = person(session)
    session.add_all(Chat(account_id=ada.id) for _ in range(9))
    session.commit()
    assert at_once(chats.create, 4) == [409] * 3
    assert len(session.scalars(select(Chat.id)).all()) == 10


def test_two_questions_at_once_in_one_chat(start):
    session = start()
    session.add(Chat(account_id=person(session).id))
    session.commit()

    def ask(own, caller):
        chats.ask(own, own.scalar(select(Chat)), caller, "hola")

    assert at_once(ask) == [409]
    assert session.scalar(select(AssistantDay.questions)) == 1


def test_confirm_pressed_many_times_at_once_acts_once(start):
    session = start()
    ada = person(session)
    project = sample(is_sample=False)
    project.created_by = ada.email
    project.members.append(ProjectMember(account_id=ada.id, role="owner"))
    pipeline = Pipeline(project=project, key="daily", name="Daily", created_by=ada.email)
    pipeline.versions.append(
        PipelineVersion(number=1, definition={"steps": []}, timezone="UTC", created_by=ada.email)
    )
    session.add(pipeline)
    session.commit()
    change = proposals.StartRun(project=project.key, pipeline="daily")
    number = proposals.write_down(session, ada, None, change).id

    refused = at_once(lambda own, caller: proposals.confirm(own, caller, number, None), 4)
    assert refused == [409] * 3
    assert len(session.scalars(select(PipelineRun.id)).all()) == 1
    session.expire_all()
    done = session.get(ChatProposal, number)
    assert (done.state, done.result) == ("confirmed", "Run 1 was asked for.")

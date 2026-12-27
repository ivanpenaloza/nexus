"""The practice project of each person: theirs, small, and enough to try the assistant."""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from nexus_api import config, db, storage
from nexus_api.assistant import ownership, proposals
from nexus_api.db import Base
from nexus_api.models import Account, AccountSession, Chat, Pipeline, PipelineRun, Project
from nexus_api.pipelines import calendar
from sqlalchemy import func, select

from nexus_seed import practice, seed
from nexus_seed.story import Story

PASSWORD = "correct horse"


def quiet(_text):
    pass


@pytest.fixture(scope="module")
def nexus(tmp_path_factory):
    """Two people with an account. The model files are here, so nothing asks MLflow."""
    folder = tmp_path_factory.mktemp("nexus")
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("NEXUS_DATABASE_URL", f"sqlite:///{folder}/nexus.db")
        patch.setenv("NEXUS_ENVIRONMENT", "local")
        patch.setenv("NEXUS_STORAGE_URL", f"file://{folder}/data")
        patch.setenv("NEXUS_PASSWORD_ITERATIONS", "1000")
        patch.setenv("NEXUS_RUN_EVALUATIONS_INLINE", "true")
        patch.setenv("NEXUS_EMAIL_DOMAINS", "bank.com")
        for cached in (config.get_settings, db.get_engine, db._session_factory):
            cached.cache_clear()
        Base.metadata.create_all(db.get_engine())
        client = TestClient(seed.app)
        for user in ("ada@bank.com", "Grace@bank.com"):
            body = {"email": user, "password": PASSWORD}
            client.post("/api/accounts/sign-up", json=body).raise_for_status()
        today = calendar.day_of(datetime.now(UTC), config.get_settings().timezone)
        story = Story(today)
        with db.new_session() as session:
            seed.confirm_place(session, "local")
            sessions = session.scalar(select(func.count()).select_from(AccountSession))
            practice.add(session, story, None, say=quiet)
            left = session.scalar(select(func.count()).select_from(AccountSession))
            assert left == sessions, "nobody stays signed in in the name of a person"
            for plan in practice.VERSIONS.values():
                place = storage.folder() / "models" / f"run-{plan.version}" / "model"
                place.mkdir(parents=True)
                story.trained(plan).booster.save_model(place / "model.ubj")
            runs = {plan.version: f"run-{plan.version}" for plan in practice.VERSIONS.values()}
            practice.add_pipelines(session, story, runs, say=quiet)
            yield session, story, runs
        db.get_engine().dispose()


def theirs(session, user):
    account = session.scalar(select(Account).where(Account.email == f"{user}@bank.com"))
    return account, practice.key_of(account)


def test_each_person_has_one_that_nobody_else_sees(nexus):
    session, *_ = nexus
    for user in ("ada", "grace"):
        account, key = theirs(session, user)
        person = seed.Person(TestClient(seed.app), account.email, PASSWORD)
        [project] = person.call("GET", "/projects")
        assert (project["key"], project["name"]) == (key, practice.NAME)
        assert project["created_by"] == account.email
        assert (project["role"], project["is_sample"]) == ("owner", True)
        evaluations = person.call("GET", f"/projects/{key}/evaluations")
        assert [e["status"] for e in evaluations] == ["succeeded"] * 4
        [saved] = person.call("GET", f"/projects/{key}/comparisons")
        assert saved["name"] == practice.COMPARISON


def test_the_assistant_can_propose_every_kind_of_change_there(nexus):
    """That is what it is for: in the big sample project it can only read."""
    session, *_ = nexus
    account, key = theirs(session, "grace")
    pipeline = {"project": key, "pipeline": practice.PIPELINE.key}
    for kind, given in (
        ("start_run", pipeline | {"day": None}),
        ("turn_on_pipeline", pipeline),
        ("change_time", pipeline | {"schedule": "0 10 * * *"}),
    ):
        plan = proposals.KINDS[kind].model_validate(given).plan(session, account)
        assert practice.PIPELINE.name in plan.title
    other, _ = theirs(session, "ada")
    with pytest.raises(Exception) as refused:
        ownership.project(session, other, key)
    assert refused.value.status_code in (403, 404)


def test_the_pipeline_is_paused_and_has_past_runs(nexus):
    session, *_ = nexus
    _, key = theirs(session, "ada")
    pipeline = session.scalar(select(Pipeline).join(Project).where(Project.key == key))
    assert (pipeline.wanted, pipeline.paused_by, pipeline.created_by) == (
        "paused",
        "ada@bank.com",
        "ada@bank.com",
    )
    runs = session.scalars(select(PipelineRun).where(PipelineRun.pipeline_id == pipeline.id))
    assert [run.state for run in runs] == ["succeeded"] * practice.PIPELINE.days


def test_the_example_chat_has_a_real_ranking(nexus):
    session, *_ = nexus
    ada = seed.Person(TestClient(seed.app), "ada@bank.com", PASSWORD)
    [chat] = ada.call("GET", "/assistant/chats")
    question, answer = ada.call("GET", f"/assistant/chats/{chat['id']}")["messages"]
    assert (question["who"], answer["who"]) == ("person", "assistant")
    [card] = answer["cards"]
    assert card["kind"] == "ranking"
    best, second = card["rows"]
    assert best["value"] > second["value"] > 0.3
    assert card["records"]["records"] == practice.CUSTOMERS
    assert [step["agent"] for step in answer["steps"]] == ["orchestrator", "models"]
    assert all(answer["steps"][1][part] for part in ("asked", "did", "answer"))


def test_doing_it_again_changes_nothing_and_a_deleted_chat_stays_deleted(nexus):
    session, story, runs = nexus
    ada = seed.Person(TestClient(seed.app), "ada@bank.com", PASSWORD)
    [chat] = ada.call("GET", "/assistant/chats")
    account, _ = theirs(session, "ada")
    session.delete(session.get(Chat, chat["id"]))
    session.commit()
    said = []
    practice.add(session, story, None, say=said.append)
    practice.add_pipelines(session, story, runs, say=said.append)
    assert said == []
    assert not session.scalar(select(func.count()).where(Chat.account_id == account.id))


def test_one_that_was_used_is_kept_and_the_others_can_go(nexus):
    """Last, because it takes one away."""
    session, *_ = nexus
    _, used = theirs(session, "ada")
    account, unused = theirs(session, "grace")
    ada = seed.Person(TestClient(seed.app), "ada@bank.com", PASSWORD)
    ada.call("PATCH", f"/projects/{used}", json={"description": "Mine"})
    said = []
    practice.remove(session, say=said.append)
    assert len(said) == 1 and "ada@bank.com" in said[0]
    keys = set(session.scalars(select(Project.key)))
    assert keys == {used}
    assert not (storage.folder() / unused).exists()
    assert not session.scalar(select(func.count()).where(Chat.account_id == account.id))

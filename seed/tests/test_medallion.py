"""The data of the sample: every level has something to look at, and it goes away with the rest."""

from datetime import UTC, date, datetime, timedelta

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from nexus_api import config, db, storage
from nexus_api.db import Base
from nexus_api.models import Account, Dataset, DatasetVersion, PipelineRun, Project
from nexus_blocks import lake
from sqlalchemy import func, select

from nexus_seed import medallion, practice, seed
from nexus_seed.story import PROJECT, Month, Story

PASSWORD = "sample people only"
HERE = f"/projects/{PROJECT}/datasets"


@pytest.fixture(scope="module")
def nexus(tmp_path_factory):
    folder = tmp_path_factory.mktemp("nexus")
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("NEXUS_DATABASE_URL", f"sqlite:///{folder}/nexus.db")
        patch.setenv("NEXUS_ENVIRONMENT", "local")
        patch.setenv("NEXUS_STORAGE_URL", f"file://{folder}/data")
        patch.setenv("NEXUS_PASSWORD_ITERATIONS", "1000")
        patch.setenv("NEXUS_RUN_EVALUATIONS_INLINE", "true")
        patch.setenv("NEXUS_ORGANIZATION", "acme")
        patch.setenv("NEXUS_ID_KEY", "k" * 48)
        for cached in (config.get_settings, db.get_engine, db._session_factory):
            cached.cache_clear()
        Base.metadata.create_all(db.get_engine())
        story = Story(datetime.now(UTC).date())
        with db.new_session() as session:
            seed.confirm_place(session, "local")
            session.add(Account(email="ana@bank.com", password_hash="x"))
            session.commit()
            seed.seed(session, password=PASSWORD, as_of=story.as_of, say=lambda _: None)
            medallion.add(session, story, say=lambda _: None)
            practice.add(session, story, ["ana@bank.com"], say=lambda _: None)
            practice.add_data(session, story)
            yield session, story
        db.get_engine().dispose()


@pytest.fixture(scope="module")
def lucia(nexus):
    return seed.Person(TestClient(seed.app), seed.OWNER, PASSWORD)


def test_every_level_has_something_to_look_at(lucia):
    found = {table["key"]: table for table in lucia.call("GET", HERE)["tables"]}
    assert {key: table["state"] for key, table in found.items()} == {
        "card-accounts": "ready",
        "credit-bureau": "stopped",
        "missed-payments": "ready",
        "card-features": "ready",
        "training-card-default": "ready",
    }
    assert found["credit-bureau"]["levels"]["silver"]["number"] == 2
    assert found["credit-bureau"]["levels"]["bronze"]["number"] == 3
    assert "9.0%" in found["credit-bureau"]["problem"]
    assert found["card-features"]["rows"] > 30_000


def test_gold_followed_its_files_and_the_training_set_has_its_three_parts(lucia):
    gold = lucia.call("GET", f"{HERE}/card-features")
    assert [version["number"] for version in gold["versions"]] == [4, 3, 2, 1]
    # The same settings as a table made on the screen, so its page shows them all.
    assert gold["settings"]["tables"] == [{"table": "credit-bureau", "columns": [], "within": 40}]
    assert gold["settings"]["columns"] == [] and gold["settings"]["least_found"] == 50
    training = lucia.call("GET", f"{HERE}/training-card-default")
    assert [version["number"] for version in training["versions"]] == [2, 1]
    detail = training["versions"][0]["detail"]
    assert detail["gap"] == 90
    assert all(part["rows"] > 500 for part in detail["parts"].values()), detail["parts"]
    assert all(0.02 < part["outcome"] < 0.4 for part in detail["parts"].values())


def test_nothing_happened_in_the_future_nor_is_left_to_do(nexus):
    session, _ = nexus
    now = datetime.now(UTC).replace(tzinfo=None)
    versions = session.scalars(select(DatasetVersion).order_by(DatasetVersion.id)).all()
    times = [version.created_at.replace(tzinfo=None) for version in versions]
    assert max(times) <= now
    theirs = [t for v, t in zip(versions, times, strict=True) if v.dataset.project.key == PROJECT]
    assert theirs == sorted(theirs)
    runs = session.scalars(select(PipelineRun)).all()
    assert {run.state for run in runs} == {"succeeded", "failed"}
    assert all(run.is_collected for run in runs)
    assert all(run.finished_at.replace(tzinfo=None) <= now for run in runs)


@pytest.mark.parametrize("plan", [medallion.SAMPLE, medallion.PRACTICE])
def test_the_files_make_sense_on_any_day_of_the_year(plan):
    for n in range(800):
        as_of = date(2027, 1, 1) + timedelta(days=n)
        for now in (datetime(as_of.year, as_of.month, as_of.day, hour, 5, tzinfo=UTC)
                    for hour in (0, 12, 23)):  # fmt: skip
            happened = medallion.timetable(plan, as_of, now)
            times = [moment for moment, _ in happened]
            assert times == sorted(times) and times[-1] < now - timedelta(minutes=15)
            ended = Month(as_of.replace(day=1)).plus(-1)
            for moment, one in happened:
                if one.table is None:
                    continue  # a training set brings no file
                known = medallion.OUTCOME_DAYS if one.table == medallion.OUTCOMES else 0
                last = ended.plus(one.last).last
                assert last + timedelta(days=known) <= moment.date(), (as_of, one)


def test_the_ids_of_silver_are_not_those_of_the_file(nexus):
    folder = storage.folder() / lake.version_folder("silver", PROJECT, "card-accounts", 1)
    silver = pd.read_parquet(folder / lake.PART)
    assert silver["customer_id"].str.match(r"^c_[0-9a-f]{24}$").all()
    assert "phone" not in silver


def test_each_person_can_prepare_a_training_set_in_their_practice_project(nexus):
    session, _ = nexus
    project = session.scalar(select(Project).where(Project.key.like("practice-%")))
    kinds = select(Dataset.kind).where(Dataset.project_id == project.id)
    assert sorted(session.scalars(kinds)) == ["shared", "table", "table", "table"]
    makers = select(Dataset.created_by).where(Dataset.project_id == project.id)
    assert set(session.scalars(makers)) == {"ana@bank.com"}


def test_adding_it_again_changes_nothing(nexus):
    session, story = nexus
    count = select(func.count()).select_from(DatasetVersion)
    before = session.scalar(count)
    medallion.add(session, story, say=lambda _: None)
    practice.add_data(session, story)
    assert session.scalar(count) == before


def test_removing_the_project_takes_its_data_away(nexus):
    session, _ = nexus
    assert seed.remove(session)
    practice.remove(session, say=lambda _: None)
    for table in (Dataset, DatasetVersion, PipelineRun):
        assert session.scalar(select(func.count()).select_from(table)) == 0
    assert not list(storage.folder().rglob("*.parquet"))
    assert not list(storage.folder().rglob("*.csv"))

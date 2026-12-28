"""The sample model, made in Nexus: its trainings really ran, and it goes away with the rest."""

from datetime import UTC, datetime

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from nexus_api import config, db, storage
from nexus_api.db import Base
from nexus_api.making import jobs
from nexus_api.models import Scoring, Training, Workspace, WorkspaceCopy, WorkspaceFile
from nexus_blocks import lake
from sqlalchemy import func, select

from nexus_seed import making, medallion, seed
from nexus_seed.story import MODEL, PROJECT, Story

PASSWORD = "sample people only"
HERE = f"/projects/{PROJECT}/models/{MODEL}"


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
        patch.delenv("MLFLOW_TRACKING_URI", raising=False)
        for cached in (config.get_settings, db.get_engine, db._session_factory):
            cached.cache_clear()
        Base.metadata.create_all(db.get_engine())
        story = Story(datetime.now(UTC).date())
        with db.new_session() as session:
            seed.confirm_place(session, "local")
            seed.seed(session, password=PASSWORD, as_of=story.as_of, say=lambda _: None)
            medallion.add(session, story, say=lambda _: None)
            making.add(session, say=print)
            yield session
        db.get_engine().dispose()


@pytest.fixture(scope="module")
def lucia(nexus):
    return seed.Person(TestClient(seed.app), seed.OWNER, PASSWORD)


def test_the_trainings_are_there_with_what_each_one_did(lucia):
    found = lucia.call("GET", f"{HERE}/trainings")
    assert [one["state"] for one in found["trainings"]] == ["finished"] * len(making.TRIES)
    assert {one["kind"] for one in found["trainings"]} == {
        "Trees",
        "Neural network",
        "PyTorch network",
    }
    assert {"max_depth", "layers"} <= set(found["settings"])
    # All of them learned something: a coin would get 0.5.
    assert all(one["validation"]["auc"] > 0.65 for one in found["trainings"])
    newest = lucia.call("GET", f"{HERE}/trainings/{found['trainings'][0]['key']}")
    assert len(newest["points"]) > 10 and newest["log"]
    assert [step["state"] for step in newest["making"]["steps"]] == ["done"] * 5


def test_a_version_waits_for_an_owner_with_its_results_and_its_scores(lucia):
    seen = lucia.call("GET", f"{HERE}/production")
    newest = seen["versions"][0]
    assert (newest["version"], newest["stage"], seen["live"]) == (4, "development", 2)
    assert newest["made_in_editor"] and newest["asked"]["by"] == seed.TRAINER
    assert newest["evaluation"]["kpis"][0]["value"] > 0.7
    [scoring] = seen["scorings"]
    assert (scoring["version"], scoring["state"]) == (4, "finished")
    scores = pd.read_parquet(lake.open_folder(scoring["address"]).file())
    assert len(scores) == scoring["rows"] > 2_000
    assert scores["customer_id"].str.match(r"^c_[0-9a-f]{24}$").all()


def test_the_files_are_those_of_the_version_and_can_be_trained_again(lucia, nexus):
    files = {f["path"]: f["text"] for f in lucia.call("GET", f"{HERE}/workspace")["files"]}
    made = nexus.scalar(select(Training).where(Training.version_id.is_not(None)))
    assert made.files == files


def test_nothing_happened_in_the_future_nor_is_left_to_do(nexus):
    now = datetime.now(UTC).replace(tzinfo=None)
    for one in nexus.scalars(select(Training)):
        times = [one.created_at, one.started_at, one.finished_at]
        assert times == sorted(times) and times[-1].replace(tzinfo=None) <= now
    assert set(nexus.scalars(select(Scoring.state))) == {"finished"}
    assert jobs._connect() is None  # the runner of the seed is not left in its place


def test_adding_it_again_changes_nothing_and_nobody_counts_as_working_there(nexus):
    making.add(nexus, say=print)
    assert nexus.scalar(select(func.count()).select_from(Training)) == len(making.TRIES)
    assert not seed.used_by_people(nexus, *seed.find(nexus))


def test_removing_the_project_takes_all_of_it_away(nexus):
    assert seed.remove(nexus)
    for table in (Workspace, WorkspaceFile, WorkspaceCopy, Training, Scoring):
        assert nexus.scalar(select(func.count()).select_from(table)) == 0
    left = [path for path in storage.folder().rglob("*") if path.is_file()]
    assert not left

"""The sample pipelines: a month of history made by the real blocks, and taken away again."""

from dataclasses import replace
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from nexus_api import clock, config, db, storage
from nexus_api.db import Base
from nexus_api.models import AuditRecord, BlockRun, Pipeline, PipelineRun, PipelineVersion
from nexus_api.pipelines import calendar
from sqlalchemy import func, select

from nexus_seed import pipelines, seed
from nexus_seed.story import PLANS, Story

PASSWORD = "sample people only"
# Shorter than the real ones, which take a minute; the late day and the second try are inside.
DAYS = {"card-default-daily": 15, "card-default-production": 4, "branch-applications-daily": 4}


def quiet(_text):
    pass


@pytest.fixture(scope="module")
def nexus(tmp_path_factory):
    """The sample project with its pipelines. The model files are here, so nothing asks MLflow."""
    folder = tmp_path_factory.mktemp("nexus")
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("NEXUS_DATABASE_URL", f"sqlite:///{folder}/nexus.db")
        patch.setenv("NEXUS_ENVIRONMENT", "local")
        patch.setenv("NEXUS_STORAGE_URL", f"file://{folder}/data")
        patch.setenv("NEXUS_PASSWORD_ITERATIONS", "1000")
        patch.setenv("NEXUS_RUN_EVALUATIONS_INLINE", "true")
        patch.setenv("NEXUS_EMAIL_DOMAINS", "bank.com")
        shorter = [replace(one, days=DAYS.get(one.key, 0)) for one in pipelines.SAMPLES]
        patch.setattr(pipelines, "SAMPLES", shorter)
        for cached in (config.get_settings, db.get_engine, db._session_factory):
            cached.cache_clear()
        Base.metadata.create_all(db.get_engine())
        today = calendar.day_of(datetime.now(UTC), config.get_settings().timezone)
        story = Story(today)
        with db.new_session() as session:
            seed.confirm_place(session, "local")
            seed.seed(session, password=PASSWORD, as_of=today, say=quiet)
            for plan in PLANS:
                place = storage.folder() / "models" / f"run-{plan.version}" / "model"
                place.mkdir(parents=True)
                story.trained(plan).booster.save_model(place / "model.ubj")
            seed.link_runs(session, {plan.version: f"run-{plan.version}" for plan in PLANS})
            pipelines.add(session, story, say=quiet)
            yield session, story
        db.get_engine().dispose()


def test_every_pipeline_has_the_history_of_the_story(nexus):
    session, _ = nexus
    found = {pipeline.key: pipeline for pipeline in session.scalars(select(Pipeline))}
    assert set(found) == {sample.key for sample in pipelines.SAMPLES}
    for sample in pipelines.SAMPLES:
        pipeline = found[sample.key]
        runs = session.scalars(
            select(PipelineRun)
            .where(PipelineRun.pipeline_id == pipeline.id)
            .order_by(PipelineRun.number)
        ).all()
        assert len(runs) == sample.days, sample.key
        assert pipeline.wanted == ("paused" if sample.paused_days else "on")
        states = [run.state for run in runs]
        assert states == ["succeeded"] * (sample.days - sample.last_fails) + (
            ["failed"] * sample.last_fails
        )
        assert all(run.trigger == "sample" for run in runs)


def test_one_block_was_tried_twice_and_its_times_are_in_order(nexus):
    session, _ = nexus
    again = session.scalars(select(BlockRun).where(BlockRun.attempt == 2)).all()
    assert [block.block for block in again] == ["score_new"]
    [first] = [b for b in again[0].run.blocks if (b.block, b.attempt) == ("score_new", 1)]
    assert first.state == "failed" and first.finished_at < again[0].started_at
    for run in session.scalars(select(PipelineRun)):
        assert run.started_at < run.finished_at
        assert all(b.started_at <= b.finished_at <= run.finished_at for b in run.blocks)


def test_the_activity_says_when_it_happened_in_the_story(nexus):
    session, _ = nexus
    lines = session.scalars(select(AuditRecord).where(AuditRecord.action.like("pipeline.%")))
    ages = {(line.action, (datetime.now(UTC) - clock.aware(line.at)).days) for line in lines}
    assert ("pipeline.paused", 14) in ages
    assert all(age >= 14 for _, age in ages)


def test_people_see_them_through_the_api(nexus):
    lucia = seed.Person(TestClient(seed.app), seed.OWNER, PASSWORD)
    listed = lucia.call("GET", "/pipelines")["pipelines"]
    assert len(listed) == len(pipelines.SAMPLES)
    branch = next(p for p in listed if p["key"] == "branch-applications-daily")
    assert branch["needs_person"] == "The last run failed"


def test_adding_them_again_changes_nothing(nexus):
    session, story = nexus
    count = select(func.count()).select_from(PipelineRun)
    before = session.scalar(count)
    pipelines.add(session, story, say=quiet)
    assert session.scalar(count) == before


def test_removing_the_project_takes_everything_away(nexus):
    session, _ = nexus
    assert seed.remove(session)
    for table in (Pipeline, PipelineVersion, PipelineRun, BlockRun):
        assert session.scalar(select(func.count()).select_from(table)) == 0
    assert not list((storage.folder() / "runs").glob("nexus-d*"))

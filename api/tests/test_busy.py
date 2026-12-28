"""The server turns itself off only when this says that nothing is running."""

from datetime import timedelta

import pytest

from nexus_api import busy, db
from nexus_api.clock import now
from nexus_api.config import get_settings
from nexus_api.models import (
    Account,
    Evaluation,
    Model,
    ModelVersion,
    PastJob,
    Pipeline,
    PipelineRun,
    PipelineVersion,
    Project,
    Scoring,
    Training,
    Upload,
)

WHO = "ada@bank.com"
TODAY = now().date()


@pytest.fixture
def session(client, ada, project):
    with db.new_session() as open_session:
        yield open_session


def some(table, **values):
    """A row with only what this test looks at: the rest is empty text, zero or an empty list."""
    row = {}
    for column in table.__table__.columns:
        if column.name in values:
            row[column.name] = values[column.name]
        elif not (column.nullable or column.primary_key or column.default or column.server_default):
            kind = column.type.python_type
            empty = {"date": TODAY, "datetime": now(), "object": {}}  # JSON says "object"
            name = kind.__name__
            row[column.name] = empty[name] if name in empty else kind()
    return table(**row)


@pytest.fixture
def add(session):
    def _add(table, **values):
        one = some(table, **values)
        session.add(one)
        session.commit()
        return one.id

    return _add


@pytest.fixture
def model(session, add):
    first = session.query(Project).first().id
    return add(Model, project_id=first, key="m", name="M", created_by=WHO)


def test_nothing_is_running_in_a_quiet_installation(session, capsys):
    assert session.query(Account).count() == 1
    assert busy.running(session) == {}
    busy.main()
    assert capsys.readouterr().out == ""


@pytest.mark.parametrize("state", ["waiting", "checking", "training"])
def test_a_training_keeps_it_on_until_it_ends(session, add, model, capsys, state):
    one = add(Training, model_id=model, number=1, code="a", state=state, created_by=WHO)
    session.get(Training, one).created_at = now() - timedelta(days=4)  # also after many days
    session.commit()
    assert busy.running(session) == {"training": 1}
    busy.main()
    assert capsys.readouterr().out == "1 x training\n"
    for ended in ("finished", "failed", "stopped"):
        session.get(Training, one).state = ended
        session.commit()
        assert busy.running(session) == {}


def test_a_long_training_keeps_it_on_only_until_its_machine_has_it(
    session, add, model, monkeypatch
):
    one = add(Training, model_id=model, number=1, code="a", created_by=WHO, is_long=True)
    add(Training, model_id=model, number=2, code="b", created_by=WHO, state="training")

    def many(state) -> int:
        session.get(Training, one).state = state
        session.commit()
        return busy.running(session)["training"]

    # In one computer the place where the code runs turns off with the rest.
    assert [many(state) for state in ("waiting", "checking", "training")] == [2, 2, 2]
    monkeypatch.setenv("NEXUS_JOBS_PLACE", "kubernetes")
    get_settings.cache_clear()
    assert [many(state) for state in ("waiting", "checking", "training")] == [2, 1, 1]


def test_a_version_being_made_and_a_scoring_keep_it_on(session, add, model):
    one = add(Training, model_id=model, number=1, code="a", state="finished", created_by=WHO)
    session.get(Training, one).making = {"state": "running"}
    version = add(ModelVersion, model_id=model, created_by=WHO)
    add(Scoring, version_id=version, code="b", state="running", created_by=WHO)
    assert busy.running(session) == {"version being made": 1, "scoring": 1}


def test_an_evaluation_keeps_it_on_unless_it_was_lost(session, add, model):
    first = session.query(Project).first().id
    file = add(Upload, project_id=first, created_by=WHO)
    one = add(
        Evaluation, project_id=first, model_id=model, upload_id=file, status="running", columns={}
    )
    assert busy.running(session) == {"evaluation": 1}
    session.get(Evaluation, one).created_at = now() - timedelta(days=1)
    session.commit()
    assert busy.running(session) == {}


def test_pipelines_keep_it_on_but_not_a_group_that_someone_paused(session, add):
    first = session.query(Project).first().id
    pipeline = add(Pipeline, project_id=first, created_by=WHO)
    version = add(PipelineVersion, pipeline_id=pipeline, created_by=WHO)
    group = add(PastJob, pipeline_id=pipeline, created_by=WHO, state="paused")

    def run(number, state, group_id=None):
        return add(
            PipelineRun,
            pipeline_id=pipeline,
            version_id=version,
            past_job_id=group_id,
            number=number,
            state=state,
        )

    run(1, "requested", group)
    assert busy.running(session) == {}
    run(2, "running", group)  # it had begun before the pause
    assert busy.running(session) == {"pipeline run": 1}
    run(3, "requested")
    assert busy.running(session) == {"pipeline run": 2}
    session.get(PastJob, group).state = "running"
    session.commit()
    assert busy.running(session) == {"pipeline run": 3, "group of past days": 1}

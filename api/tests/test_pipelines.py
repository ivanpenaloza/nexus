"""Pipelines through the API, on an engine in memory: people, the loop and what runs leave."""

import json
import re
import threading
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest
from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from nexus_api import clock, db, storage, tracker
from nexus_api.models import (
    BlockRun,
    Evaluation,
    Model,
    ModelVersion,
    Pipeline,
    PipelineRun,
    Project,
    SeedProject,
)
from nexus_api.pipelines import actions, calendar, engine, publish, sync
from tests.conftest import scored_csv
from tests.fake_engine import FakeEngine

PLACE = "/projects/retail-risk/pipelines"
CODE = Path(__file__).parents[1] / "nexus_api"
TODAY = calendar.day_of(datetime.now(UTC), "America/Mexico_City")


@pytest.fixture
def airflow(monkeypatch):
    """Not the real one: what Nexus sees through the port."""
    fake = FakeEngine()
    monkeypatch.setattr(engine, "_connect", lambda: fake)
    return fake


@pytest.fixture
def daily(client, airflow, ada, project) -> str:
    """A pipeline of a sample project that scores with version 1, at 09:00."""
    body = {"key": "card-default", "name": "Card default", "model_type": "binary"}
    ada.post(f"/projects/{project}/models", json=body)
    with db.new_session() as session:
        found = session.scalar(select(Project))
        session.add(SeedProject(project_id=found.id, as_of=TODAY))
        session.scalar(select(ModelVersion)).training_run = "run-of-version-1"
        session.commit()
    body = {
        "name": "Card default daily",
        "kind": "score",
        "model": "card-default",
        "version": 1,
        "schedule": "0 9 * * *",
        "finish_by": "09:30",
    }
    made = ada.post(f"/projects/{project}/pipelines", json=body)
    assert made.status_code == 201, made.text
    turn(airflow)
    return f"{PLACE}/card-default-daily"


def turn(fake, times: int = 1, steps: int = 1) -> None:
    """The loop, and the engine doing one block after each turn."""
    for _ in range(times):
        with db.new_session() as session:
            sync.Turn(session, fake).run()
        for _ in range(steps):
            fake.story.step()


def start(ada, daily, **body) -> int:
    answer = ada.post(f"{daily}/runs", json={"as_of": str(TODAY), **body})
    assert answer.status_code == 201, answer.text
    return answer.json()["number"]


def finish(fake) -> None:
    turn(fake, 8)


def states(run: dict) -> dict[str, str]:
    return {block["id"]: block["state"] for block in run["blocks"]}


# The adapter pattern ----------------------------------------------------------------------


def test_only_the_adapters_know_airflow_and_mlflow():
    """Screens talk to the API, the API to the port, and only the adapter to Airflow."""
    adapters = {"pipelines/airflow", "mlflow_tracker.py", "training.py"}
    for path in CODE.rglob("*.py"):
        name = str(path.relative_to(CODE))
        if any(name.startswith(adapter) for adapter in adapters):
            continue
        code = path.read_text()
        assert "import httpx" not in code, name
        imports = re.findall(r"^\s*(?:from|import) .*(?:airflow|mlflow).*$", code, re.M)
        chosen_here = {"pipelines/engine.py", "tracker.py"}  # where the adapter is chosen
        assert not imports or name in chosen_here, (name, imports)
    portal = Path(__file__).parents[2] / "portal" / "src"
    for path in [*portal.rglob("*.ts"), *portal.rglob("*.tsx")]:
        if "__tests__" not in path.parts:
            assert not re.search(r":8280|:8281|/api/v2|/api/2\.0", path.read_text()), path


def test_the_portal_gets_exactly_the_fields_it_was_promised(daily, airflow, ada, project):
    """types.ts is the contract with the screens."""
    number = start(ada, daily)
    finish(airflow)
    text = (Path(__file__).parents[2] / "portal/src/pipelines/types.ts").read_text()

    def fields(name: str) -> set[str]:
        start_at = text.index(f"export type {name} = ")
        first = text[start_at : text.index("\n", start_at)]
        if first.endswith("};"):
            return set(re.findall(r"[{;] (\w+)\??:", first))
        body = text[start_at : text.index("\n};", start_at)]
        own = set(re.findall(r"^  (\w+)\??:", body, re.M))
        for parent in re.findall(r"= (\w+) & \{", body.splitlines()[0]):
            own |= fields(parent)
        return own

    def get(path: str):
        answer = ada.get(path)
        assert answer.status_code == 200, answer.text
        return answer.json()

    one = get(daily)
    run = get(f"{daily}/runs/{number}")
    block = get(f"{daily}/runs/{number}/blocks/extract")
    row = get(f"{daily}/runs")["runs"][0]
    state = get("/engine")
    days = f"first={TODAY}&last={TODAY + timedelta(days=2)}"
    job = ada.post(
        f"{daily}/past-days", json={"first": "2026-01-01", "last": "2026-01-02", "which": "all"}
    ).json()
    for name, found in {
        "Pipeline": get("/pipelines")["pipelines"][0],
        "PipelineDetail": one,
        "BlockInfo": one["blocks"][0],
        "Field": one["blocks"][0]["fields"][0],
        "PipelineVersion": one["versions"][0],
        "RunBrief": one["last_run"],
        "RunRow": row,
        "RunCell": row["cells"][0],
        "RunDetail": run,
        "RunBlock": run["blocks"][0],
        "Attempt": run["blocks"][0]["attempts"][0],
        "BlockDetail": block,
        "Port": get(f"{daily}/runs/{number}/blocks/features")["inputs"][0],
        "ScheduleItem": get(f"/schedule?{days}")["items"][-1],
        "Engine": state,
        "PastJob": job,
        "PipelineChoices": get(f"/projects/{project}/pipeline-choices"),
    }.items():
        assert set(found) == fields(name), name


# People -----------------------------------------------------------------------------------------


def test_a_run_asked_for_by_a_person_goes_to_its_end(daily, airflow, ada):
    number = start(ada, daily, note="Month end", settings={"extract": {"max_no_state": 8}})
    run = ada.get(f"{daily}/runs/{number}").json()
    assert (run["state"], run["requested_by"], run["note"]) == ("requested", "ada", "Month end")
    finish(airflow)
    run = ada.get(f"{daily}/runs/{number}").json()
    assert run["state"] == "succeeded"
    assert set(states(run).values()) == {"succeeded"}
    [asked] = [told["request"] for told in airflow.story.runs.values()]
    assert asked.settings == {"extract": {"max_no_state": 8}}
    assert (asked.as_of, asked.requested_by) == (TODAY, "ada")


@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({"as_of": str(TODAY + timedelta(days=1))}, 422),
        ({"as_of": str(TODAY), "settings": {"extract": {"rows": 900}}}, 422),  # not for one run
        ({"as_of": str(TODAY), "settings": {"extract": {"max_no_state": 200}}}, 422),
        ({"as_of": str(TODAY), "settings": {"unknown": {}}}, 422),
    ],
)
def test_what_cannot_be_asked_of_a_run_is_refused(daily, ada, body, code):
    assert ada.post(f"{daily}/runs", json=body).status_code == code
    assert ada.get(f"{daily}/runs").json()["runs"] == []


def test_a_viewer_sees_and_changes_nothing_and_others_see_nothing(
    daily, airflow, ada, grace, project
):
    number = start(ada, daily)
    assert grace.get(daily).status_code == 403
    assert grace.get("/pipelines").json()["pipelines"] == []
    hidden = grace.get("/engine").json()["waiting"]
    assert hidden and {block["pipeline_name"] for block in hidden} == {None}

    ada.put(f"/projects/{project}/members", json={"user": "grace", "role": "viewer"})
    assert grace.get(daily).json()["role"] == "viewer"
    for method, path, body in (
        ("PUT", "/wanted", {"wanted": "paused"}),
        ("PUT", "/schedule", {"schedule": None, "finish_by": None}),
        ("POST", "/runs", {"as_of": str(TODAY)}),
        ("POST", "/past-days", {"first": str(TODAY), "last": str(TODAY), "which": "all"}),
        ("POST", f"/runs/{number}/stop", {}),
        ("POST", f"/runs/{number}/again", {}),
        ("POST", f"/runs/{number}/mark", {"state": "failed", "reason": "x"}),
    ):
        assert grace.request(method, daily + path, json=body).status_code == 403, path
    table = f"{daily}/runs/{number}/blocks/extract/table?output=records"
    assert grace.get(table).status_code == 403


def test_stopping_a_run(daily, airflow, ada):
    number = start(ada, daily)
    turn(airflow, 2)
    run = ada.post(f"{daily}/runs/{number}/stop").json()
    assert (run["state"], run["can"]["again"]) == ("stopped", True)
    assert set(states(run).values()) == {"succeeded", "not_run"}
    assert ada.post(f"{daily}/runs/{number}/stop").status_code == 409
    assert ada.get(daily).json()["needs_person"] is None


def test_a_run_the_engine_never_got_is_stopped_here(daily, airflow, ada):
    airflow.is_down = True
    number = start(ada, daily)
    assert ada.post(f"{daily}/runs/{number}/stop").json()["state"] == "stopped"
    airflow.is_down = False
    turn(airflow, 2)
    assert airflow.story.runs == {}


def test_running_a_block_again_keeps_its_first_try(daily, airflow, ada):
    airflow.story.outcomes = {"nexus-d000001": {"score_new": "failed"}}
    number = start(ada, daily)
    finish(airflow)
    run = ada.get(f"{daily}/runs/{number}").json()
    assert run["failed_block"]["id"] == "score_new"
    assert states(run)["evaluate"] == "not_run"
    assert ada.get(daily).json()["needs_person"] == "The last run failed"

    airflow.story.outcomes = {}
    again = ada.post(f"{daily}/runs/{number}/again", json={"block": "score_new"}).json()
    assert (again["number"], again["state"]) == (number, "queued")
    finish(airflow)
    run = ada.get(f"{daily}/runs/{number}").json()
    tries = {b["id"]: [t["state"] for t in b["attempts"]] for b in run["blocks"]}
    assert run["state"] == "succeeded"
    assert tries["score_new"] == ["failed", "succeeded"]
    assert tries["extract"] == ["succeeded"]


def test_marking_needs_a_reason_and_is_written_down(daily, airflow, ada, project):
    airflow.story.outcomes = {"nexus-d000001": {"extract": "failed"}}
    number = start(ada, daily)
    finish(airflow)
    mark = f"{daily}/runs/{number}/mark"
    assert ada.post(mark, json={"state": "succeeded", "reason": ""}).status_code == 422
    started = {"state": "skipped", "reason": "x", "block": "extract"}
    assert ada.post(mark, json=started).status_code == 409
    run = ada.post(mark, json={"state": "succeeded", "reason": "Seen by hand"}).json()
    assert run["state"] == "succeeded" and "Seen by hand" in run["actions"][-1]["text"]
    lines = ada.get(f"/projects/{project}/activity").json()
    assert lines[0]["action"] == "run.marked"


def test_pausing_waits_for_the_run_that_is_going(daily, airflow, ada):
    start(ada, daily)
    turn(airflow, 2)
    ada.put(f"{daily}/wanted", json={"wanted": "pausing"})
    turn(airflow)
    assert ada.get(daily).json()["wanted"] == "pausing"
    finish(airflow)
    airflow.story.wanted["nexus-d000001"] = "paused"  # as Airflow does when the run ends
    turn(airflow)
    found = ada.get(daily).json()
    assert (found["wanted"], found["paused_by"], found["next_runs"]) == ("paused", "ada", [])
    assert ada.put(f"{daily}/wanted", json={"wanted": "on"}).json()["paused_by"] is None
    turn(airflow)
    assert airflow.story.wanted["nexus-d000001"] == "on"


def test_another_time_makes_another_version_and_the_old_run_ends(daily, airflow, ada):
    number = start(ada, daily)
    turn(airflow, 2)
    changed = ada.put(f"{daily}/schedule", json={"schedule": "30 8 * * 1-5", "finish_by": None})
    assert (changed.json()["version"], changed.json()["schedule_text"]) == (
        2,
        "Monday to Friday at 08:30",
    )
    turn(airflow)
    assert set(airflow.story.plans) == {"nexus-d000001", "nexus-d000002"}
    assert airflow.story.wanted["nexus-d000001"] == "pausing"
    finish(airflow)
    assert ada.get(f"{daily}/runs/{number}").json()["state"] == "succeeded"
    turn(airflow)
    assert set(airflow.story.plans) == {"nexus-d000002"}
    detail = ada.get(daily).json()
    assert detail["versions"][1]["changes"][0].startswith("It runs: Monday to Friday")
    # The engine no longer has the old run: repeating it is a new run for the same day.
    again = ada.post(f"{daily}/runs/{number}/again", json={}).json()
    assert (again["number"], again["version"], again["state"]) == (number + 1, 2, "requested")


@pytest.mark.parametrize(
    "schedule",
    ["* * * * *", "0 9 * *", "99 9 * * *", "0 9 31 2 1 7", "0 9 30 2 *", "0 R * * *"],
)
def test_a_schedule_that_cannot_be_used_is_refused_in_words(daily, ada, schedule):
    answer = ada.get("/schedule-check", params={"schedule": schedule})
    assert answer.status_code == 422 and answer.json()["detail"]["message"]


def test_the_time_can_change_while_runs_wait(daily, airflow, ada):
    airflow.is_down = True
    number = start(ada, daily)
    ask = {"first": "2026-11-02", "last": "2026-11-04", "which": "all"}
    ada.post(f"{daily}/past-days", json=ask)
    changed = ada.put(f"{daily}/schedule", json={"schedule": "0 8 * * *", "finish_by": None})
    assert changed.status_code == 200, changed.text
    airflow.is_down = False
    turn(airflow, 30)
    runs = ada.get(f"{daily}/runs").json()["runs"]
    assert [(r["state"], r["version"]) for r in runs] == [("succeeded", 2)] * 4
    assert {key[0] for key in airflow.story.runs} == {"nexus-d000002", "nexus-d000002-past"}
    assert ada.get(f"{daily}/runs/{number}").json()["state"] == "succeeded"


# When an answer is lost, the engine may be running what Nexus thinks is waiting ------------


@pytest.fixture
def lost(daily, airflow, ada) -> int:
    """A run that the engine took without Nexus hearing it."""
    airflow.loses_answers = True
    number = start(ada, daily)
    turn(airflow)
    airflow.loses_answers = False
    assert ada.get(f"{daily}/runs/{number}").json()["state"] == "requested"
    return number


def test_stopping_it_really_stops_it(lost, daily, airflow, ada):
    assert ada.post(f"{daily}/runs/{lost}/stop").json()["state"] == "stopped"
    finish(airflow)
    assert [told["state"] for told in airflow.story.runs.values()] == ["failed"]
    assert ada.get(f"{daily}/runs/{lost}").json()["state"] == "stopped"


def test_stopping_it_while_the_engine_is_silent_promises_nothing(lost, daily, airflow, ada):
    airflow.is_down = True
    assert ada.post(f"{daily}/runs/{lost}/stop").status_code == 503
    airflow.is_down = False
    finish(airflow)
    assert ada.get(f"{daily}/runs/{lost}").json()["state"] == "succeeded"


def test_stopping_it_when_it_never_arrived(lost, daily, airflow, ada):
    airflow.story.runs.clear()
    assert ada.post(f"{daily}/runs/{lost}/stop").json()["state"] == "stopped"
    finish(airflow)
    assert airflow.story.runs == {}


def test_changing_the_time_does_not_run_it_twice(lost, daily, airflow, ada):
    ada.put(f"{daily}/schedule", json={"schedule": "0 8 * * *", "finish_by": None})
    finish(airflow)
    assert [key[0] for key in airflow.story.runs] == ["nexus-d000001"]
    assert ada.get(f"{daily}/runs/{lost}").json()["state"] == "succeeded"


@pytest.mark.parametrize("arrived", [True, False])
def test_stopping_past_days_keeps_the_day_that_may_be_running(daily, airflow, ada, arrived):
    ask = {"first": "2026-11-02", "last": "2026-11-06", "which": "all"}
    job = ada.post(f"{daily}/past-days", json=ask).json()
    turn(airflow)  # the engine reads the copy that runs past days
    airflow.story.runs.clear()
    with db.new_session() as session:  # as it was before the first day was sent
        for run in session.scalars(select(PipelineRun)):
            run.state, run.engine_run_id = "requested", None
        session.commit()
    airflow.loses_answers = True
    turn(airflow)
    airflow.loses_answers = False
    if not arrived:
        airflow.story.runs.clear()
    ada.put(f"/past-jobs/{job['id']}", json={"state": "stopped"})
    finish(airflow)
    [run] = ada.get(f"{daily}/runs").json()["runs"]
    assert run["state"] == "succeeded" and len(airflow.story.runs) == 1


# Past days ----------------------------------------------------------------------------------------


def test_past_days_run_one_at_a_time_and_can_wait_or_stop(daily, airflow, ada):
    ask = {"first": "2026-11-02", "last": "2026-11-06", "which": "empty"}
    seen = ada.get(f"{daily}/past-days", params=ask).json()
    assert seen["count"] == 5
    job = ada.post(f"{daily}/past-days", json=ask).json()
    turn(airflow, 2)
    past = [key for key in airflow.story.runs if key[0] == "nexus-d000001-past"]
    assert len(past) == 1
    assert ada.get(f"{daily}/past-days", params=ask).json()["count"] == 0

    path = f"/past-jobs/{job['id']}"
    ada.put(path, json={"state": "paused"})
    turn(airflow, 10)
    assert len(airflow.story.runs) == 1
    ada.put(path, json={"state": "running"})
    turn(airflow, 3)
    assert len(airflow.story.runs) == 2
    ada.put(path, json={"state": "stopped"})
    finish(airflow)
    [job] = ada.get("/past-jobs").json()
    assert (job["state"], job["total"], job["done"]) == ("stopped", 5, 2)
    assert ada.put(path, json={"state": "running"}).status_code == 409
    assert len(ada.get(f"{daily}/runs").json()["runs"]) == 2


# The loop -------------------------------------------------------------------------------------------


def test_nothing_is_lost_or_repeated_when_the_engine_goes_away(daily, airflow, ada):
    airflow.loses_answers = True  # it takes the run, and its answer never arrives
    number = start(ada, daily)
    turn(airflow)
    assert ada.get("/pipelines").json()["engine"]["state"] == "down"
    assert ada.get(f"{daily}/runs/{number}").json()["state"] == "requested"
    answer = ada.post(f"{daily}/runs/{number}/mark", json={"state": "failed", "reason": "x"})
    assert answer.status_code == 409

    airflow.loses_answers = False
    finish(airflow)
    assert ada.get("/pipelines").json()["engine"]["state"] == "ok"
    assert len(airflow.story.runs) == 1
    assert ada.get(f"{daily}/runs/{number}").json()["state"] == "succeeded"

    airflow.is_down = True
    answer = ada.post(f"{daily}/runs/{number}/again", json={})
    assert answer.status_code == 503
    run = ada.get(f"{daily}/runs/{number}").json()
    assert run["state"] == "succeeded" and len(run["actions"]) == 1  # nothing was changed


def test_a_run_of_the_schedule_is_written_down_once(daily, airflow, ada):
    at = datetime.now(UTC).replace(microsecond=0)
    airflow.story.add_run("nexus-d000001", "scheduled__1", scheduled=at)
    airflow.story.add_run("nexus-d000001", "manual__by_someone_else")
    finish(airflow)
    [run] = ada.get(f"{daily}/runs").json()["runs"]
    assert (run["trigger"], run["state"], run["requested_by"]) == ("schedule", "succeeded", None)


def test_a_block_that_is_tried_again_shows_both_tries(daily, airflow, ada):
    airflow.story.outcomes = {"nexus-d000001": {"score_new": "retrying"}}
    number = start(ada, daily)
    turn(airflow, 6)
    run = ada.get(f"{daily}/runs/{number}").json()
    block = next(b for b in run["blocks"] if b["id"] == "score_new")
    assert (block["state"], len(block["attempts"])) == ("retrying", 1)
    assert block["attempts"][0]["state"] == "failed" and block["retry_at"]


def test_times_that_passed_with_the_computer_off_are_missed(daily, airflow, ada):
    with db.new_session() as session:
        pipeline = session.scalar(select(Pipeline))
        past = datetime.now(UTC) - timedelta(days=3)
        pipeline.on_since = pipeline.versions[0].created_at = past
        session.commit()
    turn(airflow)
    assert ada.get(f"{daily}/runs").json()["runs"] == []  # it only just came back
    with clock.pretend(datetime.now(UTC) + timedelta(minutes=2)):
        turn(airflow, 2)
    missed = ada.get(f"{daily}/runs").json()["runs"]
    assert len(missed) in (2, 3) and {run["state"] for run in missed} == {"missed"}
    # When the engine does start one of them late, it takes its place instead of repeating it.
    at = datetime.fromisoformat(missed[-1]["expected_at"])
    airflow.story.add_run("nexus-d000001", "scheduled__late", scheduled=at)
    finish(airflow)
    runs = ada.get(f"{daily}/runs").json()["runs"]
    assert len(runs) == len(missed) and runs[-1]["state"] == "succeeded"
    assert runs[-1]["is_late"] is (at + timedelta(minutes=30) < datetime.now(UTC))


def test_a_pipeline_that_cannot_be_read_needs_a_person(daily, airflow, ada):
    airflow.problem = "SyntaxError: invalid syntax"
    turn(airflow)
    found = ada.get(daily).json()
    assert (found["ready"], found["ready_problem"]) == ("error", "SyntaxError: invalid syntax")
    assert found["needs_person"]


def test_a_run_that_the_engine_refuses_ends_in_words(daily, airflow, ada, project):
    airflow.refuses = True
    number = start(ada, daily)
    turn(airflow)
    run = ada.get(f"{daily}/runs/{number}").json()
    assert (run["state"], run["problem"]) == ("failed", "It could not start: not like this")
    assert ada.get(f"/projects/{project}/activity").json()[0]["action"] == "run.failed"
    with db.new_session() as session:
        assert session.scalar(select(PipelineRun)).is_collected


def test_a_missed_run_that_already_ended_when_seen_is_still_kept(daily, airflow, ada, project):
    with db.new_session() as session:
        pipeline = session.scalar(select(Pipeline))
        past = datetime.now(UTC) - timedelta(days=2)
        pipeline.on_since = pipeline.versions[0].created_at = past
        session.commit()
    turn(airflow)
    with clock.pretend(datetime.now(UTC) + timedelta(minutes=2)):
        turn(airflow, 2)
    missed = ada.get(f"{daily}/runs").json()["runs"][-1]
    at = datetime.fromisoformat(missed["expected_at"])
    airflow.story.add_run("nexus-d000001", "scheduled__late", scheduled=at)
    for _ in range(8):
        airflow.story.step()
    turn(airflow)
    run = ada.get(f"{daily}/runs/{missed['number']}").json()
    assert run["state"] == "succeeded"
    activity = ada.get(f"/projects/{project}/activity").json()
    assert (activity[0]["user_name"], activity[0]["action"]) == ("Schedule", "run.succeeded")


def test_the_loop_goes_on_after_the_database_was_away(daily, airflow, ada, monkeypatch):
    number, stop, asked = start(ada, daily), threading.Event(), []

    def is_mine(_lock) -> bool:
        asked.append(1)
        if len(asked) == 1:
            raise OperationalError("select", {}, Exception("the connection was closed"))
        if len(asked) == 3:
            stop.set()
        return True

    monkeypatch.setattr(sync, "_is_mine", is_mine)
    monkeypatch.setattr(sync, "QUIET_SECONDS", 0.01)
    monkeypatch.setattr(sync, "LIVE_SECONDS", 0.01)
    monkeypatch.setattr(tracker, "get_tracker", lambda: None)
    monkeypatch.setattr(sync, "get_engine", lambda: airflow)
    sync.loop(stop)
    assert ada.get(f"{daily}/runs/{number}").json()["state"] != "requested"


# What runs leave in Nexus ------------------------------------------------------------------------------


def leave(fake, block: str, result: dict) -> None:
    """Writes the result of a try, as the block itself would."""
    [key] = fake.story.runs
    attempt = fake.story.runs[key]["tasks"][block]["attempt"]
    folder = storage.folder() / "runs" / key[0] / key[1] / block / f"try-{attempt}"
    folder.mkdir(parents=True, exist_ok=True)
    empty = {"block": "x@1", "status": "succeeded", "outputs": {}, "metrics": {}, "error": None}
    (folder / "result.json").write_text(json.dumps(empty | result))


def test_a_repeated_evaluation_is_kept_once_and_measured_again(client, airflow, ada, project):
    models = f"/projects/{project}/models"
    ada.post(models, json={"key": "churn", "name": "Churn", "model_type": "binary"})
    file = {"file": ("scored.csv", scored_csv(), "text/csv")}
    upload = ada.post(f"/projects/{project}/uploads", files=file).json()
    columns = {"prediction": "score", "target": "defaulted"}
    body = {"name": "May", "model": "churn", "upload_id": upload["id"], "columns": columns}
    first = ada.post(f"/projects/{project}/evaluations", json=body | {"version": 1}).json()
    body = {"name": "Churn again", "kind": "repeat", "evaluation": first["id"]}
    assert ada.post(f"/projects/{project}/pipelines", json=body).status_code == 201
    turn(airflow)
    place = f"{PLACE}/churn-again"
    number = start(ada, place)
    turn(airflow, 2)

    records = "runs/known.parquet"
    (storage.folder() / "runs").mkdir(exist_ok=True)
    pd.read_csv(storage.folder() / next(iter(_stored()))).to_parquet(storage.folder() / records)
    report = storage.folder() / "runs/report.json"
    with db.new_session() as session:
        content = session.scalar(select(Evaluation)).report
    report.write_text(json.dumps(content | {"comparison": None}))
    made = {"records": records, "report": "runs/report.json", "columns": columns, "options": {}}
    left = {"evaluation": made | {"segments": [], "checks": [], "days": None}}
    turn(airflow, 1)
    leave(airflow, "evaluate", left)
    finish(airflow)
    run = ada.get(f"{place}/runs/{number}").json()
    assert run["state"] == "succeeded" and run["evaluation"]
    listed = ada.get(f"/projects/{project}/evaluations").json()
    assert [e["name"] for e in listed][0].startswith("Churn again")
    assert len(listed) == 2

    ada.post(f"{place}/runs/{number}/again", json={"block": "evaluate"})
    leave(airflow, "evaluate", left)
    finish(airflow)
    assert len(ada.get(f"/projects/{project}/evaluations").json()) == 2


def _stored() -> list[str]:
    folder = storage.folder()
    return [str(path.relative_to(folder)) for path in folder.rglob("*.csv")]


def test_a_trained_version_gets_its_number_and_never_replaces_one_of_a_person(
    daily, airflow, ada, project
):
    body = {"name": "Training", "kind": "train", "model": "card-default"}
    assert ada.post(f"/projects/{project}/pipelines", json=body).status_code == 201
    versions = f"/projects/{project}/models/card-default/versions"
    ada.post(versions, json={"notes": ""})  # version 2, which MLflow does not know
    turn(airflow)
    start(ada, f"{PLACE}/training")
    turn(airflow, 1, steps=3)
    output = {"model": {"kind": "model", "run_id": "new-run", "version": 2}}
    leave(airflow, "train", {"outputs": output})
    finish(airflow)
    with db.new_session() as session:
        model = session.scalar(select(Model))
        found = {v.version: (v.training_run, v.notes) for v in model.versions}
    assert found[2] == (None, "")
    assert found[3][0] == "new-run" and "In MLflow it is version 2" in found[3][1]


def test_the_log_and_the_table_of_a_block(daily, airflow, ada, project):
    number = start(ada, daily)
    turn(airflow, 1)
    [key] = airflow.story.runs
    folder = f"runs/{key[0]}/{key[1]}/extract/try-1"
    frame = pd.DataFrame({"account_id": ["A1", "A2"], "monthly_income": [1.5, None]})
    leave(
        airflow,
        "extract",
        {"outputs": {"records": {"kind": "table", "key": f"{folder}/records.parquet", "rows": 2}}},
    )
    frame.to_parquet(storage.folder() / folder / "records.parquet")
    line = {"at": "2026-12-24T15:00:00+00:00", "level": "INFO", "text": "2 rows"}
    half = '{"at": "2026-12-'  # the block is writing this line right now
    (storage.folder() / folder / "log.jsonl").write_text(json.dumps(line) + "\n" + half)
    finish(airflow)
    block = f"{daily}/runs/{number}/blocks/extract"
    log = ada.get(f"{block}/log?attempt=1").json()
    assert log == {"lines": [line | {"from": "block"}], "is_finished": True}
    both = ada.get(f"{block}/log?attempt=1&with_engine=true").json()["lines"]
    assert {one["from"] for one in both} == {"block", "engine"}
    airflow.is_down = True
    both = ada.get(f"{block}/log?attempt=1&with_engine=true").json()["lines"]
    assert both[0]["level"] == "WARN" and both[-1]["text"] == "2 rows"

    table = ada.get(f"{block}/table?output=records").json()
    assert table["rows"] == [["A1", 1.5], ["A2", None]] and table["total"] == 2
    assert ada.get(f"/projects/{project}/activity").json()[0]["action"] == "records.opened"


def test_every_run_has_its_own_number_and_no_block_is_repeated(daily, airflow, ada):
    for _ in range(3):
        start(ada, daily)
    finish(airflow)
    with db.new_session() as session:
        assert sorted(session.scalars(select(PipelineRun.number))) == [1, 2, 3]
        tries = session.execute(select(BlockRun.run_id, BlockRun.block, BlockRun.attempt)).all()
    assert len(tries) == len(set(tries)) == 3 * 5


# Calendar ----------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("schedule", "words"),
    [
        (None, "Only by hand"),
        ("0 9 * * *", "Every day at 09:00"),
        ("15 * * * *", "Every hour, at minute 15"),
        ("30 8 * * 1-5", "Monday to Friday at 08:30"),
        ("0 7 * * 1,4", "Every Monday and Thursday at 07:00"),
        ("0 7 * * 0", "Every Sunday at 07:00"),
        ("0 2 1 * *", "Day 1 of each month at 02:00"),
        ("0 2 1 1 *", "At the times of 0 2 1 1 *"),
    ],
)
def test_schedules_in_words(schedule, words):
    assert calendar.in_words(schedule) == words


def test_every_past_day_is_there_when_the_clocks_change():
    version = SimpleNamespace(timezone="America/New_York", schedule=None)
    first, last = date(2026, 10, 30), date(2026, 11, 4)  # 1 November has 25 hours
    assert list(actions._times_by_day(version, first, last)) == [
        first + timedelta(days=n) for n in range(6)
    ]


def test_the_limit_can_be_on_the_next_day():
    late = datetime(2026, 12, 25, 5, 0, tzinfo=UTC)  # 23:00 on the 24th in Mexico City
    limit = calendar.limit(late, "01:00", "America/Mexico_City")
    assert limit == datetime(2026, 12, 25, 7, 0, tzinfo=UTC)


def test_a_pipeline_without_its_model_file_is_not_published(daily, ada, project):
    ada.post(f"/projects/{project}/models/card-default/versions", json={"notes": ""})
    body = {"name": "Other", "kind": "score", "model": "card-default", "version": 2}
    answer = ada.post(f"/projects/{project}/pipelines", json=body)
    assert answer.status_code == 422
    assert "no model file" in answer.json()["detail"]["message"]
    assert len(ada.get("/pipelines").json()["pipelines"]) == 1
    assert publish.PAST == "-past"

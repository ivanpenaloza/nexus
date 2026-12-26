"""What every engine must do for Nexus. Each test runs with every adapter there is.

The real Airflow takes part when Nexus is running on this computer:
    NEXUS_LIVE_AIRFLOW=yes pytest -n0 -k real tests/test_engine_contract.py
"""

import os
import subprocess
import time
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import httpx
import pytest

from nexus_api.pipelines.airflow import dags
from nexus_api.pipelines.airflow.adapter import AirflowEngine
from nexus_api.pipelines.airflow.client import AirflowClient
from nexus_api.pipelines.engine import (
    AlreadyThere,
    EngineDown,
    NotThere,
    Plan,
    PlannedBlock,
    RunRequest,
)
from tests.fake_engine import FakeAirflow, FakeEngine

ROOT = Path(__file__).parents[2]
LIVE = os.environ.get("NEXUS_LIVE_AIRFLOW") == "yes"


def plan(name: str, first: dict | None = None) -> Plan:
    """Two blocks. ``first``: what the first one reads, which decides how it ends."""
    about = {"project": "contract", "key": name, "name": name, "model": None, "model_type": None}

    def block(id: str, kind: str, config: dict, inputs: dict) -> PlannedBlock:
        step = {"id": id, "block": kind, "title": id.title(), "config": config}
        spec = {"pipeline": about, "step": step, "inputs": inputs, "before": [], "models": {}}
        return PlannedBlock(id, id.title(), 1, 5, 2, 5, spec)

    known = {"known": "extract.known"}
    return Plan(
        id=f"nexus-dcontract-{name}",
        title=f"Contract, {name}",
        description="",
        project="contract",
        mode="manual",
        schedule=None,
        timezone="America/Mexico_City",
        starts=datetime.now(UTC),
        max_hours=1,
        blocks=(
            block("extract", *(first or GOOD)),
            block("features", "features.standard@1", {}, known | {"records": "extract.records"}),
        ),
        order=(("extract", "features"),),
    )


GOOD = ("extract.sample@1", {"rows": 200}, {})
WRONG = ("extract.sample@1", {"rows": 200, "max_no_state": 0, "complete_min": 100}, {})
BROKEN = ("extract.file@1", {"file": "nothing-can-read-this.parquet"}, {})
SUCCEEDS, FAILS = plan("succeeds"), plan("fails", WRONG)
RETRIES = plan("retries", BROKEN)
ALL = [SUCCEEDS, FAILS, RETRIES]
OUTCOMES = {FAILS.id: {"extract": "failed"}, RETRIES.id: {"extract": "retrying"}}


class InMemory:
    def __init__(self) -> None:
        self.engine = FakeEngine(OUTCOMES)
        self.engine.publish(ALL)

    def wait(self) -> None:
        self.engine.story.step()

    def silence(self):
        self.engine.is_down = True
        return self.engine


class Simulated:
    """The adapter that is really used, talking to an Airflow in memory."""

    def __init__(self, folder: Path) -> None:
        self.airflow = FakeAirflow(OUTCOMES)
        web = httpx.Client(base_url="http://airflow", transport=httpx.MockTransport(self.airflow))
        client = AirflowClient(web, "nexus", FakeAirflow.PASSWORD)
        self.engine = AirflowEngine(client, folder)
        self.engine.publish(ALL)
        self.airflow.read(ALL)

    def wait(self) -> None:
        self.airflow.story.step()

    def silence(self):
        self.airflow.is_down = True
        return self.engine


class Live:
    """The Airflow of this computer. Its real pipelines are not touched: these have other names."""

    def __init__(self) -> None:
        lines = (ROOT / ".env").read_text().splitlines()
        secrets = dict(line.split("=", 1) for line in lines if "=" in line)
        self.client = AirflowClient(
            httpx.Client(base_url="http://localhost:8280", timeout=10),
            "nexus",
            secrets["NEXUS_AIRFLOW_PASSWORD"],
        )
        self.engine = AirflowEngine(self.client, Path("/nowhere"))
        self._in_api("printf broken > /data/nothing-can-read-this.parquet")
        for one in ALL:
            for name, text in sorted(dags.files_of(one).items()):
                self._in_api(f"cat > /dags/{name}", text)
        end = time.time() + 60
        while {p.id for p in ALL} - {p.id for p in self.engine.published()}:
            assert time.time() < end, self.engine.client.import_errors()
            time.sleep(1)

    def _in_api(self, command: str, text: str = "") -> None:
        ask = ["docker", "compose", "exec", "-T", "api", "sh", "-c", command]
        subprocess.run(ask, input=text, text=True, cwd=ROOT, check=True, capture_output=True)

    def wait(self) -> None:
        time.sleep(0.5)

    def silence(self):
        web = httpx.Client(base_url="http://localhost:9", timeout=1)
        return AirflowEngine(AirflowClient(web, "nexus", "x"), Path("/nowhere"))

    def close(self) -> None:
        self._in_api("rm -rf /dags/nexus-dcontract-* /data/runs/nexus-dcontract-*")
        self._in_api("rm -f /data/nothing-can-read-this.parquet")
        for one in ALL:
            self.client._ask("DELETE", f"dags/{one.id}")


@pytest.fixture(scope="module")
def live():
    if not LIVE:
        pytest.skip("only with NEXUS_LIVE_AIRFLOW=yes and Nexus running")
    place = Live()
    yield place
    place.close()


@pytest.fixture(params=["in memory", "simulated Airflow", "real Airflow"])
def place(request, tmp_path):
    if request.param == "real Airflow":
        return request.getfixturevalue("live")
    return InMemory() if request.param == "in memory" else Simulated(tmp_path)


def start(place, one: Plan) -> str:
    request = RunRequest(id=f"nexus__{uuid4().hex[:8]}", as_of=date(2026, 12, 20), settings={})
    place.engine.start(one.id, request)
    return request.id


def until(place, one: Plan, run: str, is_so) -> dict:
    """Waits for the blocks of a run to be in some state, and returns them."""
    for _ in range(90):
        blocks = {block.block: block for block in place.engine.blocks(one.id, run)}
        if is_so(place.engine.run(one.id, run).state, blocks):
            return blocks
        place.wait()
    raise AssertionError(f"it did not happen: {blocks}")


def ended(state: str, _blocks: dict) -> bool:
    return state in ("succeeded", "failed")


def test_it_says_how_it_is(place):
    health = place.engine.health()
    assert health.version and health.places_total == 3
    assert set(health.parts) == {"scheduler", "reader"}
    assert all(part.is_ok and part.last_at.tzinfo for part in health.parts.values())


def test_it_has_what_was_published_and_can_pause_it(place):
    def wanted() -> str:
        found = {published.id: published for published in place.engine.published()}
        assert found[SUCCEEDS.id].problem is None
        return found[SUCCEEDS.id].wanted

    assert wanted() == "on"
    place.engine.set_wanted(SUCCEEDS.id, "paused")
    assert wanted() == "paused"
    place.engine.set_wanted(SUCCEEDS.id, "on")
    assert wanted() == "on"


def test_a_good_run_goes_to_its_end(place):
    before = datetime.now(UTC) - timedelta(minutes=1)
    run = start(place, SUCCEEDS)
    blocks = until(place, SUCCEEDS, run, ended)
    told = place.engine.run(SUCCEEDS.id, run)
    assert told.state == "succeeded" and not told.is_scheduled
    assert told.started_at <= told.finished_at
    assert {b.state for b in blocks.values()} == {"succeeded"}
    assert {b.attempt for b in blocks.values()} == {1}
    assert blocks["extract"].finished_at <= blocks["features"].started_at
    assert told in place.engine.runs(before)
    assert told not in place.engine.runs(datetime.now(UTC) + timedelta(days=1))


def test_the_same_run_cannot_start_twice_nor_an_unknown_pipeline(place):
    run = start(place, SUCCEEDS)
    request = RunRequest(id=run, as_of=date(2026, 12, 20))
    with pytest.raises(AlreadyThere):
        place.engine.start(SUCCEEDS.id, request)
    with pytest.raises(NotThere):
        place.engine.start("nexus-dcontract-unknown", request)
    with pytest.raises(NotThere):
        place.engine.run(SUCCEEDS.id, "nexus__unknown")
    until(place, SUCCEEDS, run, ended)


def test_after_a_failed_block_the_next_ones_do_not_run(place):
    run = start(place, FAILS)
    blocks = until(place, FAILS, run, ended)
    assert place.engine.run(FAILS.id, run).state == "failed"
    assert blocks["extract"].state == "failed" and blocks["extract"].attempt == 1
    assert blocks["features"].state == "not_run" and blocks["features"].started_at is None


def test_running_again_makes_a_new_try_and_keeps_the_old_one(place):
    run = start(place, SUCCEEDS)
    until(place, SUCCEEDS, run, ended)
    place.engine.run_again(SUCCEEDS.id, run, ["features"])
    blocks = until(place, SUCCEEDS, run, ended)
    assert (blocks["extract"].attempt, blocks["features"].attempt) == (1, 2)
    one, two = place.engine.tries(SUCCEEDS.id, run, "features")
    assert (one.attempt, two.attempt) == (1, 2)
    assert one.finished_at <= two.started_at


def test_a_block_waiting_for_its_next_try_can_be_stopped(place):
    run = start(place, RETRIES)
    blocks = until(place, RETRIES, run, lambda _s, b: b["extract"].retry_at is not None)
    waiting = blocks["extract"]
    assert (waiting.state, waiting.attempt, waiting.started_at) == ("retrying", 2, None)
    first = place.engine.tries(RETRIES.id, run, "extract")[0]
    assert (first.attempt, first.state) == (1, "failed")

    place.engine.stop(RETRIES.id, run, "Stopped by a test")
    blocks = until(place, RETRIES, run, ended)
    assert place.engine.run(RETRIES.id, run).state == "failed"
    assert {b.state for b in blocks.values()} == {"skipped"}
    assert not any(b.started_at or b.retry_at for b in blocks.values())


def test_a_run_can_be_marked(place):
    run = start(place, FAILS)
    until(place, FAILS, run, ended)
    place.engine.mark_run(FAILS.id, run, "succeeded", "Seen by a test")
    assert place.engine.run(FAILS.id, run).state == "succeeded"


def test_marking_a_block_lets_the_next_ones_run(place):
    run = start(place, FAILS)
    until(place, FAILS, run, ended)
    place.engine.mark_block(FAILS.id, run, "extract", "succeeded", "Seen by a test")
    blocks = until(place, FAILS, run, lambda _s, b: b["features"].started_at is not None)
    assert blocks["extract"].state == "succeeded"
    until(place, FAILS, run, ended)


def test_its_log_leaves_out_what_the_block_said(place):
    run = start(place, SUCCEEDS)
    until(place, SUCCEEDS, run, ended)
    lines = place.engine.log(SUCCEEDS.id, run, "extract", 1)
    assert lines
    assert not [line for line in lines if line.text.startswith(("INFO ", "::"))]


def test_silence_is_always_the_same_error(place):
    engine = place.silence()
    request = RunRequest(id="nexus__1", as_of=date(2026, 12, 20))
    for ask in (
        engine.health,
        engine.published,
        lambda: engine.runs(None),
        lambda: engine.run(SUCCEEDS.id, "x"),
        lambda: engine.blocks(SUCCEEDS.id, "x"),
        lambda: engine.tries(SUCCEEDS.id, "x", "extract"),
        lambda: engine.log(SUCCEEDS.id, "x", "extract", 1),
        lambda: engine.set_wanted(SUCCEEDS.id, "on"),
        lambda: engine.start(SUCCEEDS.id, request),
        lambda: engine.stop(SUCCEEDS.id, "x", ""),
        lambda: engine.run_again(SUCCEEDS.id, "x", ["extract"]),
        lambda: engine.mark_run(SUCCEEDS.id, "x", "failed", ""),
        lambda: engine.mark_block(SUCCEEDS.id, "x", "extract", "failed", ""),
    ):
        with pytest.raises(EngineDown):
            ask()


def test_a_block_that_airflow_holds_back_for_lack_of_room_waits_for_a_place(tmp_path):
    """Airflow calls it "scheduled": everything before it ended, and the pool is full."""
    place = Simulated(tmp_path)
    run = start(place, SUCCEEDS)
    place.airflow.story.runs[SUCCEEDS.id, run]["tasks"]["extract"]["state"] = "scheduled"
    [waiting] = [b for b in place.engine.blocks(SUCCEEDS.id, run) if b.block == "extract"]
    assert waiting.state == "queued"

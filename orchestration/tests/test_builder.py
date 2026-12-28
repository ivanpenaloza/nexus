"""Runs inside the Airflow image, which has no pytest: python -m unittest."""

import json
import os
import signal
import tempfile
import threading
import unittest
from datetime import UTC, datetime
from pathlib import Path
from subprocess import Popen
from unittest import mock

import nexus_airflow
from airflow.dag_processing.dagbag import DagBag
from airflow.sdk.exceptions import AirflowFailException

STEPS = ["extract", "score", "check"]
ABOUT = {
    "dag_id": "nexus-d000042",
    "title": "Card default daily",
    "description": "Version 1",
    "project": "retail-risk",
    "mode": "trial",
    "schedule": "0 9 * * *",
    "timezone": "America/Mexico_City",
    "starts": "2026-12-20T10:00:00+00:00",
    "max_hours": 6,
    "steps": [
        {
            "id": name,
            "title": name.title(),
            "places": 2 if name == "score" else 1,
            "timeout_minutes": 30,
            "retries": 2,
            "retry_minutes": 5,
            "spec": {
                "step": {
                    "id": name,
                    "block": f"{name}.x@1",
                    "title": name,
                    "config": {},
                }
            },
        }
        for name in STEPS
    ],
    "edges": [["extract", "score"], ["score", "check"]],
}
# The same four lines as nexus_api.pipelines.publish.DAG_FILE.
FILE = """from airflow.sdk import DAG
from nexus_airflow import build

dag: DAG = build(__file__)
"""


class Builder(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def publish(self, **changes):
        about = ABOUT | changes
        (self.folder / f"{about['dag_id']}.json").write_text(json.dumps(about))
        (self.folder / f"{about['dag_id']}.py").write_text(FILE)

    def test_airflow_reads_what_nexus_writes(self):
        self.publish()
        self.publish(dag_id="nexus-d000042-past", schedule=None)
        bag = DagBag(str(self.folder))
        self.assertEqual(bag.import_errors, {})
        daily, past = bag.dags["nexus-d000042"], bag.dags["nexus-d000042-past"]
        self.assertEqual(daily.dag_display_name, "Card default daily")
        self.assertFalse(daily.catchup)
        self.assertEqual(daily.max_active_runs, 1)
        self.assertTrue(daily.timetable.can_be_scheduled)
        self.assertFalse(past.timetable.can_be_scheduled)
        score = daily.get_task("score")
        self.assertEqual((score.pool, score.pool_slots, score.retries), ("blocks", 2, 2))
        self.assertEqual(score.upstream_task_ids, {"extract"})

    def test_a_broken_file_is_an_error_and_not_a_missing_pipeline(self):
        self.publish()
        (self.folder / "nexus-d000042.json").write_text("{")
        self.assertEqual(len(DagBag(str(self.folder)).import_errors), 1)


class Run(unittest.TestCase):
    def test_a_run_has_its_own_day_and_settings(self):
        spec = {"step": {"id": "extract", "config": {"rows": 10, "limit": 5}}}
        conf = {
            "as_of": "2026-12-01",
            "settings": {"extract": {"limit": 9}},
            "requested_by": "ada",
        }
        made = nexus_airflow.for_run(
            spec, dag_id="d", run_id="r", conf=conf, day="2026-12-24", attempt=2
        )
        self.assertEqual(made["step"]["config"], {"rows": 10, "limit": 9})
        self.assertEqual((made["run"]["as_of"], made["run"]["attempt"]), ("2026-12-01", 2))
        self.assertEqual(spec["step"]["config"]["limit"], 5)

    def test_a_scheduled_run_is_about_the_day_in_the_time_zone_of_the_pipeline(self):
        late = datetime(2026, 12, 25, 3, 0, tzinfo=UTC)  # still the 24th in Mexico City
        self.assertEqual(nexus_airflow.day_of(late, "America/Mexico_City"), "2026-12-24")

    def test_blocks_never_get_the_passwords_of_airflow(self):
        secrets = {
            "AIRFLOW__DATABASE__SQL_ALCHEMY_CONN": "x",
            "NEXUS_AIRFLOW_PASSWORD": "x",
        }
        with mock.patch.dict(os.environ, secrets):
            given = nexus_airflow.clean_environment()
        self.assertFalse([name for name in given if "AIRFLOW" in name])

    def test_only_the_block_that_makes_the_codes_gets_their_key(self):
        with mock.patch.dict(os.environ, {"NEXUS_ID_KEY": "secret"}):
            self.assertIn("NEXUS_ID_KEY", nexus_airflow.clean_environment("data.clean@1"))
            for other in ("data.join@1", "model.train@1", ""):
                self.assertNotIn("NEXUS_ID_KEY", nexus_airflow.clean_environment(other))


class Process(unittest.TestCase):
    def test_stopping_ends_the_block(self):
        task = nexus_airflow.RunBlock(task_id="x", spec={}, timezone="UTC", places=1)
        task.child = Popen(["sleep", "30"])
        task.on_kill()
        self.assertEqual(task.child.wait(timeout=5), -signal.SIGTERM)

    def test_a_stopped_block_leaves_no_result_of_its_own_failure(self):
        task = nexus_airflow.RunBlock(task_id="x", spec={}, timezone="UTC", places=1)
        run = mock.Mock(dag_id="d", run_id="r", conf={"as_of": "2026-12-24"})
        context = {"dag_run": run, "ti": mock.Mock(try_number=1), "logical_date": None}
        spec = {"step": {"id": "x", "block": "x@1", "config": {}}, "run": {}}
        with (
            mock.patch.object(nexus_airflow, "for_run", return_value=spec),
            mock.patch.object(nexus_airflow, "BLOCKS_PYTHON", "/tests/sleeps.sh"),
            mock.patch.object(nexus_airflow, "write_result") as written,
        ):
            threading.Timer(1, task.on_kill).start()
            with self.assertRaisesRegex(AirflowFailException, "Someone stopped"):
                task.execute(context)
        written.assert_not_called()

    def test_a_block_that_uses_too_much_memory_is_ended(self):
        greedy = "import time; x = bytearray(80_000_000); time.sleep(30)"
        child = Popen([nexus_airflow.BLOCKS_PYTHON, "-c", greedy])
        guard = nexus_airflow.MemoryGuard(child, limit_mb=40)
        guard.start()
        self.assertEqual(child.wait(timeout=10), -signal.SIGKILL)
        self.assertTrue(guard.stopped)

    def test_a_killed_block_still_says_why_and_never_replaces_its_own_words(self):
        with tempfile.TemporaryDirectory() as folder:
            spec = {
                "run": {"dag_id": "d", "run_id": "manual__a+b", "attempt": 1},
                "step": {"id": "train", "block": "model.train@1"},
            }
            place = {
                "NEXUS_STORAGE_URL": f"file://{folder}",
                "NEXUS_ORGANIZATION": "acme",
                "NEXUS_ENVIRONMENT": "local",
            }
            with mock.patch.dict(os.environ, place):
                nexus_airflow.write_result(spec, datetime.now(UTC), "memory", "Too much.")
                nexus_airflow.write_result(spec, datetime.now(UTC), "bug", "Something else.")
            kept = Path(folder) / "acme-nexus-local-ml/runs/d/manual__a-b/train/try-1"
            result = json.loads((kept / "result.json").read_text())
            self.assertEqual(result["error"]["message"], "Too much.")
            self.assertEqual(len((kept / "log.jsonl").read_text().splitlines()), 1)

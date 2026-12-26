"""Turns the pipelines that Nexus publishes into Airflow Dags.

Nexus writes two files for each: ``nexus-d000042.json``, with everything about the pipeline, and
``nexus-d000042.py``, always the same four lines, which call ``build``. Only the standard library
and Airflow are used here; the blocks run in another Python.
"""

from __future__ import annotations

import json
import os
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from subprocess import PIPE, STDOUT, Popen
from typing import Any
from zoneinfo import ZoneInfo

from airflow.sdk import DAG, BaseOperator
from airflow.sdk.exceptions import AirflowFailException
from airflow.timetables.trigger import CronTriggerTimetable

PLACE_MB = 512
BLOCKS_PYTHON = os.environ.get("NEXUS_BLOCKS_PYTHON", "/opt/nexus/venv/bin/python")
BLOCKS_PATH = os.environ.get(
    "NEXUS_BLOCKS_PATH", "/opt/nexus/src/blocks:/opt/nexus/src/kpi:/opt/nexus/src/seed"
)
# The only settings a block receives: never Airflow's own passwords.
PASSED_ON = (
    "PATH",
    "HOME",
    "LANG",
    "NEXUS_ENVIRONMENT",
    "NEXUS_STORAGE_URL",
    "MLFLOW_TRACKING_URI",
    "MLFLOW_TRACKING_USERNAME",
    "MLFLOW_TRACKING_PASSWORD",
)
WRONG, KILLED = 10, -9


def build(file: str) -> DAG:
    about = json.loads(Path(file).with_suffix(".json").read_text())
    schedule = about["schedule"]
    dag = DAG(
        dag_id=about["dag_id"],
        dag_display_name=about["title"],
        description=about["description"],
        schedule=CronTriggerTimetable(schedule, timezone=about["timezone"]) if schedule else None,
        start_date=datetime.fromisoformat(about["starts"]),
        catchup=False,  # after a night switched off, only the latest missed run starts
        max_active_runs=1,
        is_paused_upon_creation=False,
        dagrun_timeout=timedelta(hours=about["max_hours"]),
        tags=["nexus", about["project"], about["mode"]],
        render_template_as_native_obj=False,
    )
    tasks = {
        step["id"]: RunBlock(
            dag=dag,
            task_id=step["id"],
            task_display_name=step["title"],
            spec=step["spec"],
            timezone=about["timezone"],
            places=step["places"],
            pool="blocks",
            pool_slots=step["places"],
            retries=step["retries"],
            retry_delay=timedelta(minutes=step["retry_minutes"]),
            execution_timeout=timedelta(minutes=step["timeout_minutes"]),
            do_xcom_push=False,
        )
        for step in about["steps"]
    }
    for before, after in about["edges"]:
        tasks[before] >> tasks[after]
    return dag


class RunBlock(BaseOperator):
    """Runs one block of Nexus as a process of its own and shows what it says."""

    def __init__(self, *, spec: dict[str, Any], timezone: str, places: int, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.spec, self.timezone, self.places = spec, timezone, places
        self.child: Popen | None = None
        self.is_stopped = False

    def execute(self, context: Any) -> None:
        run = context["dag_run"]
        spec = for_run(
            self.spec,
            dag_id=run.dag_id,
            run_id=run.run_id,
            conf=run.conf or {},
            day=day_of(context.get("logical_date"), self.timezone),
            attempt=context["ti"].try_number,
        )
        began = datetime.now(UTC)
        self.child = Popen(
            [BLOCKS_PYTHON, "-m", "nexus_blocks"],
            env=clean_environment(),
            stdin=PIPE,
            stdout=PIPE,
            stderr=STDOUT,
            text=True,
        )
        guard = MemoryGuard(self.child, self.places * PLACE_MB)
        guard.start()
        self.child.stdin.write(json.dumps(spec))
        self.child.stdin.close()
        for line in self.child.stdout:
            self.log.info("%s", line.rstrip())
        code = self.child.wait()
        self.log.info("At most %s MB of memory were used", guard.most_mb)
        if code == 0:
            return
        if self.is_stopped:  # not an error of the block, so it leaves no result
            raise AirflowFailException("Someone stopped the run.")
        if code == KILLED or guard.stopped:
            message = f"The block needed more memory than its limit of {guard.limit_mb:,} MB."
            write_result(spec, began, "memory", message)
            raise AirflowFailException(message)
        if code == WRONG:
            raise AirflowFailException("The data or a setting is wrong. See the log above.")
        write_result(spec, began, "bug", f"The block ended without a result (code {code}).")
        raise RuntimeError(f"The block ended with code {code}")

    def on_kill(self) -> None:
        """Someone stopped the run in Nexus."""
        self.is_stopped = True
        if self.child and self.child.poll() is None:
            self.child.terminate()


class MemoryGuard(threading.Thread):
    """Ends a block that uses more memory than the places it took, before others suffer."""

    def __init__(self, child: Popen, limit_mb: int) -> None:
        super().__init__(daemon=True)
        self.child, self.limit_mb = child, limit_mb
        self.most_mb, self.stopped = 0, False

    def run(self) -> None:
        while self.child.poll() is None:
            used = memory_mb(self.child.pid)
            self.most_mb = max(self.most_mb, used)
            if used > self.limit_mb:
                self.stopped = True
                self.child.kill()
                return
            time.sleep(0.25)


def memory_mb(pid: int) -> int:
    try:
        for line in Path(f"/proc/{pid}/status").read_text().splitlines():
            if line.startswith("VmRSS:"):
                return int(line.split()[1]) // 1024
    except OSError:
        pass  # it ended in the meantime
    return 0


def for_run(
    spec: dict[str, Any],
    *,
    dag_id: str,
    run_id: str,
    conf: dict,
    day: str,
    attempt: int,
) -> dict[str, Any]:
    """The step with what only this run knows: its day, its try, and settings of its own."""
    step = spec["step"]
    own = (conf.get("settings") or {}).get(step["id"], {})
    return {
        **spec,
        "step": {**step, "config": {**step["config"], **own}},
        "run": {
            "dag_id": dag_id,
            "run_id": run_id,
            "as_of": conf.get("as_of") or day,
            "attempt": attempt,
            "requested_by": conf.get("requested_by"),
        },
    }


def day_of(moment: datetime | None, timezone: str) -> str:
    return (moment or datetime.now(UTC)).astimezone(ZoneInfo(timezone)).date().isoformat()


def clean_environment() -> dict[str, str]:
    passed = {name: os.environ[name] for name in PASSED_ON if name in os.environ}
    return passed | {
        "PYTHONPATH": BLOCKS_PATH,
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
        "PYTHONWARNINGS": "ignore",
        "OMP_NUM_THREADS": "2",
        "OPENBLAS_NUM_THREADS": "2",
    }


def write_result(spec: dict[str, Any], began: datetime, kind: str, message: str) -> None:
    """A block that was killed could not write its own end, so it is written here."""
    kind_of_storage, _, place = os.environ.get("NEXUS_STORAGE_URL", "").partition(":")
    if kind_of_storage != "file":
        return
    run, step = spec["run"], spec["step"]
    name = "".join(c if c.isascii() and (c.isalnum() or c in "_-") else "-" for c in run["run_id"])
    folder = (
        Path(place.removeprefix("//"))
        / f"runs/{run['dag_id']}/{name}/{step['id']}/try-{run['attempt']}"
    )
    if (folder / "result.json").exists():
        return
    folder.mkdir(parents=True, exist_ok=True)
    now = datetime.now(UTC).isoformat()
    result = {
        "block": step["block"],
        "status": "failed",
        "started_at": began.isoformat(),
        "finished_at": now,
        "outputs": {},
        "metrics": {},
        "error": {"kind": kind, "message": message},
    }
    (folder / "result.json").write_text(json.dumps(result))
    with (folder / "log.jsonl").open("a") as log:
        log.write(json.dumps({"at": now, "level": "ERROR", "text": message}) + "\n")

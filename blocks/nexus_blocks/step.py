"""Runs one block: gives it its data, keeps its log and writes down how it ended."""

from __future__ import annotations

import logging
import os
import traceback
from datetime import UTC, date, datetime
from typing import TYPE_CHECKING, Any

from pydantic import ValidationError

from nexus_blocks import files, lake
from nexus_blocks.registry import BLOCKS, Block, BlockError, OutsideError, catalogue

if TYPE_CHECKING:
    import pandas as pd

DONE, WRONG, OUTSIDE, BUG = 0, 10, 20, 1  # how the process ends; Airflow only repeats the last two


class Step:
    """What a block can use while it runs."""

    def __init__(self, spec: dict[str, Any], folder: str) -> None:
        self.spec, self.folder = spec, folder
        run = spec["run"]
        self.as_of: date = date.fromisoformat(run["as_of"])
        self.attempt: int = int(run["attempt"])
        self.pipeline: dict[str, Any] = spec["pipeline"]
        self.models: dict[str, dict[str, Any]] = spec.get("models", {})
        self.outputs: dict[str, dict[str, Any]] = {}
        self.metrics: dict[str, dict[str, Any]] = {}
        self.extra: dict[str, Any] = {}

    # What came before ------------------------------------------------------------------

    def has(self, port: str) -> bool:
        return port in self.spec["inputs"]

    def output_of(self, port: str) -> dict[str, Any]:
        step, _, output = self.spec["inputs"][port].partition(".")
        run = self.spec["run"]
        found = files.read_json(
            f"{lake.run_folder(run['dag_id'], run['run_id'])}/{step}/result.json"
        )
        made = (found or {}).get("outputs", {}).get(output)
        if made is None:
            raise BlockError(f"The block '{step}' left no file, so there is nothing to read.")
        return made

    def read(self, port: str) -> pd.DataFrame:
        import pandas as pd

        made = self.output_of(port)
        return pd.read_parquet(files.root() / made["key"])

    def report(self, port: str) -> dict[str, Any]:
        return files.read_json(self.output_of(port)["key"]) or {}

    def results_before(self) -> list[dict[str, Any]]:
        """How the earlier blocks of this run ended."""
        run = self.spec["run"]
        folder = lake.run_folder(run["dag_id"], run["run_id"])
        return [
            {"step": name, **found}
            for name in self.spec.get("before", [])
            if (found := files.read_json(f"{folder}/{name}/result.json"))
        ]

    # What it leaves ----------------------------------------------------------------------

    def write(self, name: str, frame: pd.DataFrame) -> None:
        key = f"{self.folder}/{name}.parquet"
        frame.to_parquet(files.root() / key, index=False)
        missing = frame.isna().mean()
        self.outputs[name] = {
            "kind": "table",
            "key": key,
            "rows": len(frame),
            "bytes": (files.root() / key).stat().st_size,
            "columns": [
                {
                    "name": str(column),
                    "type": str(frame[column].dtype),
                    "missing": round(float(missing[column]), 4),
                }
                for column in frame.columns
            ],
        }

    def publish(self, name: str, version: lake.Version, file: str | None = None) -> None:
        """Says that a version of a table was written, or one of its files. Nexus keeps it."""
        about = version.manifest
        kept = next(f for f in about["files"] if file in (None, f["name"]))
        self.outputs[name] = {
            "kind": "table",
            "key": f"{version.folder}/{kept['name']}",
            "rows": kept.get("rows", about["rows"]),
            "bytes": kept["bytes"],
            "columns": about["columns"],
            "dataset": {
                "layer": about["layer"],
                "folder": about["table"],
                "number": version.number,
                "address": version.folder,
            },
        }

    def write_report(self, name: str, content: dict[str, Any]) -> None:
        key = f"{self.folder}/{name}.json"
        files.write_json(key, content)
        self.outputs[name] = {"kind": "report", "key": key}

    def write_model(self, name: str, **about: Any) -> None:
        self.outputs[name] = {"kind": "model", **about}

    def metric(
        self,
        name: str,
        label: str,
        value: float | int | str | None,
        *,
        unit: str = "number",
        at_least: float | None = None,
        at_most: float | None = None,
        track: bool = False,
    ) -> None:
        """A number people see. ``track`` also draws it run after run under the grid."""
        self.metrics[name] = {
            "label": label,
            "value": value,
            "unit": unit,
            "at_least": at_least,
            "at_most": at_most,
            "track": track,
        }

    def log(self, text: str, level: str = "INFO") -> None:
        write_line(self.folder, text, level)


def write_line(folder: str, text: str, level: str = "INFO") -> None:
    import json

    line = {"at": datetime.now(UTC).isoformat(), "level": level, "text": text}
    path = files.root() / folder / "log.jsonl"
    with path.open("a") as log:
        log.write(json.dumps(line, ensure_ascii=False) + "\n")
    print(f"{level} {text}", flush=True)


def run_step(spec: dict[str, Any]) -> int:
    """Runs the block that ``spec`` describes and returns how the process should end."""
    catalogue()
    logging.getLogger("mlflow").setLevel(logging.ERROR)
    run, about = spec["run"], spec["step"]
    parent = f"{lake.run_folder(run['dag_id'], run['run_id'])}/{about['id']}"
    folder = f"{parent}/try-{run['attempt']}"
    (files.root() / folder).mkdir(parents=True, exist_ok=True)
    (files.root() / folder / "log.jsonl").unlink(missing_ok=True)
    step = Step(spec, folder)
    started = datetime.now(UTC)
    status, problem, code = "succeeded", None, DONE
    step.log(f"Started {about['title']}, try {run['attempt']}. This run is about {run['as_of']}.")
    try:
        found = _find(about["block"])
        config = _settings(found, about.get("config", {}))
        found.fn(step, config)
        step.log("Finished.")
    except (BlockError, lake.LakeError) as wrong:
        status, code = "failed", WRONG
        problem = {"kind": "wrong", "message": str(wrong), **getattr(wrong, "detail", {})}
        step.log(str(wrong), "ERROR")
        step.log("Stopped. The same data would fail again, so there is no other try.", "ERROR")
    except OutsideError as silent:
        status, code = "failed", OUTSIDE
        problem = {"kind": "outside", "message": str(silent)}
        step.log(str(silent), "ERROR")
    except Exception as bug:  # noqa: BLE001 - whatever happened, the person must see it
        status, code = "failed", BUG
        problem = {
            "kind": "bug",
            "message": "The block stopped because of an error in its code.",
            "detail": f"{type(bug).__name__}: {bug}",
        }
        for line in traceback.format_exc().splitlines():
            step.log(line, "ERROR")
    result = {
        "block": about["block"],
        "status": status,
        "started_at": started.isoformat(),
        "finished_at": datetime.now(UTC).isoformat(),
        "outputs": step.outputs,
        "metrics": step.metrics,
        "error": problem,
        **step.extra,
    }
    files.write_json(f"{folder}/result.json", result)
    if status == "succeeded":
        files.write_json(f"{parent}/result.json", result)
    return code


def write_end(spec: dict[str, Any], began: str, kind: str, message: str) -> None:
    """How a block ended when it was killed. What the block said itself is never replaced."""
    run, about = spec["run"], spec["step"]
    parent = lake.run_folder(run["dag_id"], run["run_id"])
    folder = f"{parent}/{about['id']}/try-{run['attempt']}"
    if files.read_json(f"{folder}/result.json"):
        return
    result = {
        "block": about["block"],
        "status": "failed",
        "started_at": began,
        "finished_at": datetime.now(UTC).isoformat(),
        "outputs": {},
        "metrics": {},
        "error": {"kind": kind, "message": message},
    }
    files.write_json(f"{folder}/result.json", result)
    write_line(folder, message, "ERROR")


def _find(name: str) -> Block:
    if name not in BLOCKS:
        raise BlockError(f"This server has no block called {name}.")
    return BLOCKS[name]


def _settings(found: Block, values: dict[str, Any]):
    try:
        return found.config(**values)
    except ValidationError as wrong:
        first = wrong.errors()[0]
        name = ".".join(str(part) for part in first["loc"])
        raise BlockError(f"The setting '{name}' is not valid: {first['msg']}.") from wrong


def give_way() -> None:
    """If memory runs out, the kernel ends this process first, never Airflow."""
    try:
        with open("/proc/self/oom_score_adj", "w") as score:
            score.write("1000")
    except OSError:
        pass
    os.environ.setdefault("MLFLOW_HTTP_REQUEST_MAX_RETRIES", "2")
    os.environ.setdefault("MLFLOW_HTTP_REQUEST_TIMEOUT", "20")
    os.environ.setdefault("MLFLOW_DISABLE_TELEMETRY", "true")
    os.environ.setdefault("MLFLOW_ENABLE_ARTIFACTS_PROGRESS_BAR", "false")
    os.environ.setdefault("MLFLOW_SUPPRESS_PRINTING_URL_TO_STDOUT", "true")

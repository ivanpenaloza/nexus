"""The files that a model begins with: cut in the middle, they go on and give the same model."""

import json
import os
import pickle
import shutil
import signal
import time
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from nexus_runner import libraries
from nexus_runner.supervisor import Supervisor

from nexus_api.making import starter
from nexus_api.making.recipe import PREDICT

COLUMNS = ["balance", "limit", "age", "months", "paid"]
CUT = 13
# Stays still in one step of the first life, so it is always cut in the middle of the training.
STILL = f"""
import importlib, time

def train(data, settings, track):
    tell, is_first = track._point, track.progress and not track._saved

    def point(step, *measures):
        if step == {CUT} and is_first and settings.get("cut"):
            time.sleep(600)
        tell(step, *measures)

    track._point = point
    given = {{name: value for name, value in settings.items() if name not in ("cut", "file")}}
    return importlib.import_module(settings["file"]).train(data, given, track)
"""


def records(rows: int, seed: int) -> pd.DataFrame:
    r = np.random.default_rng(seed)
    found = pd.DataFrame(r.normal(size=(rows, len(COLUMNS))), columns=COLUMNS)
    told = found["balance"] - found["paid"] * found["limit"] + r.normal(size=rows)
    found["outcome"] = (told > 0.8).astype(int)
    found.loc[r.random(rows) < 0.1, "age"] = np.nan
    return found


def leave(folder: Path, kind: str, *, cut: bool) -> Path:
    code = starter.files("Model", "", COLUMNS, "defaulted", libraries())
    for path, text in (code | {"training/still.py": STILL}).items():
        file = folder / "in" / "code" / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)
    (folder / "in" / "data").mkdir()
    (folder / "out").mkdir()
    records(1200, 1).to_parquet(folder / "in" / "data" / "train.parquet")
    records(500, 2).to_parquet(folder / "in" / "data" / "validation.parquet")
    file = starter.SCRIPT[kind].removesuffix(".py").replace("/", ".")
    settings = starter.SETTINGS[kind] | {"cut": cut, "file": file}
    about = {"kind": "train", "train": "training/still.py", "predict": PREDICT}
    (folder / "job.json").write_text(json.dumps(about | {"settings": settings}))
    return folder


def machine(jobs: Path, work: Path, save_seconds: float) -> Supervisor:
    work.mkdir()
    return Supervisor(jobs, work, alone=False, save_seconds=save_seconds)


def until(supervisor: Supervisor, folder: Path, is_there) -> None:
    for _ in range(9000):
        supervisor.turn()
        if is_there():
            return
        time.sleep(0.02)
    raise AssertionError((folder / "out" / "log.txt").read_text())


def events(folder: Path) -> list[dict]:
    lines = (folder / "out" / "events.jsonl").read_text().splitlines()
    return [event for event in map(json.loads, lines) if "check" not in event]


@pytest.mark.parametrize("kind", list(starter.CODE))
def test_a_model_made_from_the_middle_is_the_same(tmp_path, kind):
    folders = []
    for name, cut in (("whole", False), ("cut", True)):
        jobs = tmp_path / name
        folder = leave(jobs / "job", kind, cut=cut)
        folders.append(folder)
        if cut:
            first = machine(jobs, tmp_path / f"{name}-first", save_seconds=0)
            saved = folder / "out" / "progress" / "progress.json"
            until(
                first,
                folder,
                lambda at=saved: at.exists() and json.loads(at.read_text())["step"] == CUT - 1,
            )
            [one] = first.running.values()
            os.kill(one.process.pid, signal.SIGKILL)
            one.process.wait()
            shutil.rmtree(first.work)
            (folder / "out" / "started").unlink()
        second = machine(jobs, tmp_path / f"{name}-second", save_seconds=600)
        until(second, folder, (folder / "out" / "end.json").exists)
        end = json.loads((folder / "out" / "end.json").read_text())
        assert end["state"] == "finished", (folder / "out" / "log.txt").read_text()

    whole, cut = folders
    assert f"It goes on after step {CUT - 1}," in (cut / "out" / "log.txt").read_text()
    assert events(cut) == events(whole) and len(events(whole)) > CUT + 5
    if kind == "trees":
        left = [(one / "out" / "model.ubj").read_bytes() for one in folders]
        assert left[0] == left[1]
        return
    models = [pickle.loads((one / "out" / "model.pkl").read_bytes()) for one in folders]
    new = records(300, 3)[COLUMNS]
    assert np.array_equal(*(model.predict_proba(new) for model in models))

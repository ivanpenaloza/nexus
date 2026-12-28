"""One job, in a process of its own: it loads the code of a person and says what happens.

    python -m nexus_runner.work <folder> <number of the pipe for the events>
        <seconds of processor> <seconds between one save and the next>

Everything here runs beside code that nobody has read, so nothing that it says is trusted: Nexus
measures the KPIs itself, on answers that this process never has.
"""

from __future__ import annotations

import copy
import importlib
import json
import os
import pickle
import random
import resource
import sys
import time
import traceback
import types
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import xgboost as xgb

from nexus_runner import LARGEST_FILE, LARGEST_MODEL, SCORES
from nexus_runner.closed import no_network
from nexus_runner.progress import Progress
from nexus_runner.track import Data, Track, measures

SOME = 400  # records of the first try, which only shows that the code runs
OF_JOBS = 20_000  # the users of the jobs begin here; see the supervisor
# What models call the records that they keep to compare with new ones.
KEPT = ("_fit_X", "support_vectors_", "X_train_", "X_fit_")

RUNS, TESTS, ONE_EACH = "It runs", "Its tests pass", "One result for each record"


class Refused(Exception):
    """The code ran, and what it did cannot be used. The text says why."""


class Work:
    def __init__(self, folder: Path, events: int, save_seconds: float) -> None:
        self.folder, self.events, self.save_seconds = folder, events, save_seconds
        self.code = folder / "code"
        self.job = json.loads((folder / "job.json").read_text())

    def say(self, **event: Any) -> None:
        os.write(self.events, (json.dumps(event) + "\n").encode())

    # Loading ---------------------------------------------------------------

    def function(self, path: str, name: str) -> Any:
        if not (self.code / path).is_file():
            raise Refused(f"There is no file called {path}.")
        module = importlib.import_module(path.removesuffix(".py").replace("/", "."))
        found = getattr(module, name, None)
        if not callable(found):
            raise Refused(f"{path} has no function called {name}.")
        return found

    def table(self, name: str) -> pd.DataFrame:
        return pd.read_parquet(self.folder / "data" / f"{name}.parquet")

    def scores(self, model: Any, records: pd.DataFrame) -> np.ndarray:
        """One probability for each record, or the reason why not."""
        path = self.job["predict"]
        predict = self.function(path, "predict")
        made = np.asarray(predict(model, records.copy()), dtype=float)
        if made.shape != (len(records),):
            raise Refused(
                f"{path} gave {'x'.join(map(str, made.shape))} results for {len(records)} records."
            )
        if not np.isfinite(made).all():
            raise Refused(f"{path} gave results that are not numbers.")
        if made.min() < 0 or made.max() > 1:
            raise Refused(f"{path} must give probabilities, from 0 to 1.")
        return made

    # Training ---------------------------------------------------------------

    def train(self) -> None:
        data = Data(self.table("train"), self.table("validation"))
        settings = self.job["settings"]
        track = Track(data, self.say, Progress(self.folder, self.save_seconds, self.say))
        with _Check(self, RUNS):
            learn = self.function(self.job["train"], "train")
            few = Data(_some(data.train), _some(data.validation))
            tried = learn(few, copy.deepcopy(settings), Track(few, lambda **_: None))
            if tried is None:
                raise Refused(f"train in {self.job['train']} must return the model.")
        with _Check(self, TESTS):
            self._tests()
        with _Check(self, ONE_EACH):
            self.scores(tried, few.validation.drop(columns="outcome"))

        rows = f"{len(data.train):,} rows, {len(data.validation):,} to validate"
        print(f"Training with {rows}", flush=True)
        _same_luck()
        began = time.monotonic()
        model = learn(data, copy.deepcopy(settings), track)
        found = {
            part: measures(records["outcome"], self.scores(model, records.drop(columns="outcome")))
            for part, records in (("train", data.train), ("validation", data.validation))
        }
        if _keeps_records(model, len(data.train)):
            raise Refused(
                "This kind of model keeps records of customers inside, so it cannot be saved. "
                "Use trees or a network."
            )
        self._save(model)
        print(
            f"Ready in {time.monotonic() - began:.1f} s: AUC {found['validation']['auc']:.1%} on "
            "validation data",
            flush=True,
        )
        self.say(result={**found, "best_step": track.best_step})

    def _tests(self) -> None:
        """The functions called test_ of the files tests/test_*.py."""
        done = 0
        for path in sorted((self.code / "tests").glob("test_*.py")):
            module = importlib.import_module(f"tests.{path.stem}")
            for name in [n for n in vars(module) if n.startswith("test_")]:
                try:
                    getattr(module, name)()
                except AssertionError as wrong:
                    said = f": {wrong}" if str(wrong) else "."
                    raise Refused(f"{name} in tests/{path.name} does not pass{said}") from wrong
                done += 1
        print(f"{done} {'test passes' if done == 1 else 'tests pass'}", flush=True)

    def _save(self, model: Any) -> None:
        if isinstance(model, xgb.Booster):
            path = self.folder / "out" / "model.ubj"
            model.save_model(path)
        else:
            path = self.folder / "out" / "model.pkl"
            path.write_bytes(pickle.dumps(model))
        if path.stat().st_size > LARGEST_MODEL:
            raise Refused("The model is larger than 100 MB. Use fewer trees or smaller layers.")

    # Scoring ---------------------------------------------------------------

    def score(self) -> None:
        records = self.table("records")
        made = self.scores(self._open(), records)
        (self.folder / "out" / SCORES).write_bytes(made.astype("<f8").tobytes())
        print(f"{len(records):,} records scored, {made.mean():.1%} on average", flush=True)
        self.say(result={"rows": len(records)})

    def _open(self) -> Any:
        [path] = (self.folder / "model").iterdir()
        if path.suffix == ".ubj":
            model = xgb.Booster()
            model.load_model(path)
            return model
        # Only here, where there is nothing to take: opening it runs what is inside.
        return pickle.loads(path.read_bytes())


class _Check:
    """A check that Nexus shows with its name while it runs."""

    def __init__(self, work: Work, name: str) -> None:
        self.work, self.name = work, name

    def __enter__(self) -> None:
        self.work.say(check=self.name, state="running")

    def __exit__(self, kind: Any, wrong: BaseException | None, _: Any) -> None:
        state = "passed" if wrong is None else "failed"
        why = in_words(wrong, self.work.code) if wrong is not None else None
        self.work.say(check=self.name, state=state, why=why)


def _some(records: pd.DataFrame) -> pd.DataFrame:
    """A few records with both outcomes."""
    parts = [
        part.sample(min(len(part), SOME // 2), random_state=1)
        for _, part in records.groupby("outcome")
    ]
    return pd.concat(parts).sort_index()


def _same_luck() -> None:
    """The same code and records give the same model, however often it is trained."""
    random.seed(1)
    np.random.seed(1)
    if torch := sys.modules.get("torch"):
        torch.manual_seed(1)


def _keeps_records(model: Any, rows: int) -> bool:
    """Tells a person who did it without knowing. It does not find every way, and the code runs
    beside it, so what is not from XGBoost never leaves Nexus."""
    torch = sys.modules.get("torch")
    seen: set[int] = set()
    waiting = [model]
    while waiting:
        one = waiting.pop()
        if id(one) in seen or len(seen) > 100_000:
            continue
        seen.add(id(one))
        if isinstance(one, pd.DataFrame | pd.Series):
            return True
        if torch and isinstance(one, torch.Tensor) and one.ndim and one.shape[0] == rows:
            return True
        if isinstance(one, np.ndarray):
            if one.ndim and one.shape[0] == rows:
                return True
            if one.dtype == object:
                waiting += list(one.flat)
        elif isinstance(one, dict):
            waiting += list(one.values())
        elif isinstance(one, list | tuple | set):
            if len(one) == rows:
                return True
            waiting += list(one)
        elif hasattr(one, "__dict__") and not isinstance(one, type):
            inside = vars(one)
            if any(inside.get(name) is not None for name in KEPT):
                return True
            waiting += list(inside.values())
    return False


def in_words(wrong: BaseException, code: Path) -> str:
    """What went wrong, with the line of the person's own file where it did."""
    if isinstance(wrong, Refused):
        return str(wrong)
    if isinstance(wrong, SyntaxError) and wrong.filename:
        place, line = Path(wrong.filename), wrong.lineno
        if place.is_relative_to(code):
            return f"{place.relative_to(code)}, line {line}: {wrong.msg}."
    said = f"{type(wrong).__name__}: {wrong}".splitlines()[0][:300]
    mine = [
        f
        for f in traceback.extract_tb(wrong.__traceback__)
        if Path(f.filename).is_relative_to(code)
    ]
    if not mine:
        return said
    return f"{Path(mine[-1].filename).relative_to(code)}, line {mine[-1].lineno}: {said}"


def limit(seconds: int) -> None:
    """Set before the code of anybody is loaded; nobody but root can raise them again."""
    limits = {
        resource.RLIMIT_CPU: seconds,
        resource.RLIMIT_CORE: 0,
        resource.RLIMIT_FSIZE: LARGEST_FILE,
        resource.RLIMIT_NOFILE: 256,
    }
    if os.getuid() >= OF_JOBS:  # counted for each user, so not for a person at their computer
        limits[resource.RLIMIT_NPROC] = 64
        # If there is no memory left this process goes, and never the supervisor.
        Path("/proc/self/oom_score_adj").write_text("1000")
    for what, most in limits.items():
        resource.setrlimit(what, (most, most))


def _find_first(code: Path) -> None:
    """The folders of the person go before a library that has one with the same name."""
    sys.path.insert(0, str(code))
    for folder in code.iterdir():
        is_known = folder.name in sys.modules or folder.name in sys.stdlib_module_names
        if folder.is_dir() and not is_known and not (folder / "__init__.py").exists():
            package = types.ModuleType(folder.name)
            package.__path__ = [str(folder)]
            sys.modules[folder.name] = package


def main(folder: Path, events: int, save_seconds: float) -> int:
    work = Work(folder, events, save_seconds)
    _find_first(work.code)
    sys.dont_write_bytecode = True
    os.chdir(work.code)
    _same_luck()
    try:
        {"train": work.train, "score": work.score}[work.job["kind"]]()
    except (Exception, SystemExit) as wrong:  # noqa: BLE001 - whatever the code of a person does
        if not isinstance(wrong, Refused):
            traceback.print_exc()
        work.say(problem=in_words(wrong, work.code))
        return 1
    return 0


if __name__ == "__main__":
    # Under its own name, and not as __main__, so that a saved model finds its classes again.
    from nexus_runner import work

    work.limit(int(sys.argv[3]))
    no_network()
    sys.exit(work.main(Path(sys.argv[1]).resolve(), int(sys.argv[2]), float(sys.argv[4])))

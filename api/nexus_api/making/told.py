"""What the code of a person said while it ran, with only what can be used.

It comes from a process where that code runs, so every value is looked at: nothing else reaches
the database or a screen.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

RUNS, TESTS, ONE_EACH = "It runs", "Its tests pass", "One result for each record"
OF_THE_RUNNER = (RUNS, TESTS, ONE_EACH)
STATES = ("running", "passed", "failed")
MEASURES = ("train_auc", "train_logloss", "val_auc", "val_logloss")
MOST_POINTS = 5000


@dataclass
class Told:
    checks: dict[str, dict[str, Any]] = field(default_factory=dict)
    points: list[dict[str, Any]] = field(default_factory=list)
    # {"train": {"auc", "logloss"}, "validation": {...}, "best_step"}
    results: dict[str, Any] = field(default_factory=dict)


def read(events: list[dict[str, Any]]) -> Told:
    told = Told()
    for event in events:
        if event.get("check") in OF_THE_RUNNER and event.get("state") in STATES:
            why = event.get("why")
            about = {"state": event["state"], "why": words(why)}
            told.checks[event["check"]] = about
        elif isinstance(event.get("point"), dict) and len(told.points) < MOST_POINTS:
            if point := _point(event["point"]):
                told.points.append(point)
        elif isinstance(event.get("result"), dict):
            told.results = _results(event["result"])
    return told


def words(text: Any) -> str | None:
    """What the database can keep: a text of a program can have halves of letters."""
    if not isinstance(text, str) or not text:
        return None
    return text.replace("\x00", "")[:500].encode("utf-8", "replace").decode()


def _number(value: Any) -> float | None:
    if not isinstance(value, int | float) or isinstance(value, bool):
        return None
    try:
        value = float(value)
    except OverflowError:  # a whole number with hundreds of digits
        return None
    return round(value, 6) if math.isfinite(value) else None


def _step(value: Any) -> int | None:
    is_step = isinstance(value, int) and not isinstance(value, bool) and 0 <= value < 10**9
    return value if is_step else None


def _point(told: dict[str, Any]) -> dict[str, Any] | None:
    found = {name: _number(told.get(name)) for name in MEASURES}
    step = _step(told.get("step"))
    return {"step": step, **found} if step is not None and None not in found.values() else None


def _results(told: dict[str, Any]) -> dict[str, Any]:
    found: dict[str, Any] = {"best_step": _step(told.get("best_step"))}
    for part in ("train", "validation"):
        there = told.get(part) if isinstance(told.get(part), dict) else {}
        kept = {name: _number(there.get(name)) for name in ("auc", "logloss")}
        found[part] = {name: value for name, value in kept.items() if value is not None}
    return found

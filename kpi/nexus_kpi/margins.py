"""How far a difference between two evaluations could move by luck."""

from __future__ import annotations

from typing import Any

import numpy as np

from nexus_kpi.evaluate import values_of
from nexus_kpi.registry import Scored

ROUNDS = 200
FEWEST_ROUNDS = 60
MOST_ROWS = 10_000_000  # over all the rounds, so that a very large file still ends
CONFIDENCE = 95


def margins(newer: Scored, older: Scored, model_type: str, *, seed: int = 1) -> dict[str, Any]:
    """The range where each KPI's difference (newer - older) falls in 95 of 100 samples.

    Draws the records again and again, with replacement, and measures both evaluations each
    time. When both scored the same records, each round takes the same ones for both, which
    gives a narrower and fairer range. It covers luck in the records, not in the training.
    """
    same_records = newer.frame.index.equals(older.frame.index) and np.array_equal(
        newer.target, older.target
    )
    sizes = len(newer.frame), len(older.frame)
    rounds = max(FEWEST_ROUNDS, min(ROUNDS, MOST_ROWS // max(sizes)))
    random = np.random.default_rng(seed)

    found: dict[str, list[float]] = {}
    for _ in range(rounds):
        rows = random.integers(0, sizes[0], sizes[0])
        others = rows if same_records else random.integers(0, sizes[1], sizes[1])
        a, b = (
            values_of(_take(newer, rows), model_type),
            values_of(_take(older, others), model_type),
        )
        for name in a.keys() & b.keys():
            if a[name] is not None and b[name] is not None:
                found.setdefault(name, []).append(a[name] - b[name])

    tail = (100 - CONFIDENCE) / 2
    return {
        "same_records": same_records,
        "rounds": rounds,
        "confidence": CONFIDENCE,
        "ranges": {
            name: [float(v) for v in np.percentile(values, [tail, 100 - tail])]
            for name, values in found.items()
            if len(values) == rounds  # one that often cannot be measured has no honest range
        },
    }


def _take(data: Scored, rows: np.ndarray) -> Scored:
    return Scored(data.frame.iloc[rows], data.columns, data.options)

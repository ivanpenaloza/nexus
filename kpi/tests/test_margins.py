import numpy as np
import pandas as pd
import pytest

from nexus_kpi.evaluate import prepare
from nexus_kpi.margins import margins


def scored(noise: float, rows: int = 3000, seed: int = 1, name: str = "score"):
    random = np.random.default_rng(seed)
    target = (random.random(rows) < 0.2).astype(int)
    score = 0.3 + 0.3 * target + np.random.default_rng(seed + 50).normal(0, noise, rows)
    frame = pd.DataFrame({name: np.clip(score, 0, 1), "target": target})
    return prepare(frame, "binary", {"prediction": name, "target": "target"})


def test_a_clear_improvement_is_not_luck():
    result = margins(scored(0.1), scored(0.4), "binary")
    low, high = result["ranges"]["auc"]
    assert result["same_records"]
    assert 0 < low < high


def test_two_equal_models_could_differ_by_luck():
    result = margins(scored(0.3), scored(0.3, seed=2), "binary")
    low, high = result["ranges"]["auc"]
    assert not result["same_records"]
    assert low < 0 < high


def test_the_same_scores_never_differ():
    result = margins(scored(0.3), scored(0.3), "binary")
    assert result["ranges"]["auc"] == pytest.approx([0, 0])


def test_the_answer_is_the_same_every_time():
    assert margins(scored(0.1), scored(0.3), "binary") == margins(
        scored(0.1), scored(0.3), "binary"
    )

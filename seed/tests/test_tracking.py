from datetime import date

import pytest

from nexus_seed import tracking
from nexus_seed.story import EXAMPLES, Story, examples


@pytest.fixture
def mlflow(tmp_path, monkeypatch):
    """MLflow keeping everything in a folder."""
    monkeypatch.setenv("MLFLOW_ALLOW_FILE_STORE", "true")
    monkeypatch.setenv("MLFLOW_TRACKING_URI", f"file://{tmp_path}")
    return tracking._client()


def runs(client):
    experiment = client.get_experiment_by_name(tracking.EXPERIMENT)
    found = client.search_runs([experiment.experiment_id], max_results=1000)
    return {run.info.run_id: run for run in found}


def test_runs_are_recorded_once_and_come_back_once_after_a_refresh(mlflow):
    story = Story(date(2026, 12, 24))
    made = tracking.record(story, say=lambda _: None)
    recorded = runs(mlflow)
    assert sorted(made) == [1, 2, 3]
    assert len(recorded) == EXAMPLES + 3

    version = recorded[made[1]].data.params
    assert (version["max_depth"], version["subsample"], version["reg_lambda"]) == ("1", "1", "1")
    [first] = [r for r in recorded.values() if r.info.run_name == "Run 1"]
    assert first.data.tags["nexus.measured_on"] == "card-default-2026-08.csv"
    assert 0.7 < first.data.metrics["test/auc"] < 0.85

    assert tracking.record(story, say=lambda _: None) == made
    assert runs(mlflow).keys() == recorded.keys()

    tracking.remove()
    again = tracking.record(story, say=lambda _: None)
    assert len(runs(mlflow)) == EXAMPLES + 3
    assert again.keys() == made.keys()


def test_examples_try_each_setting_from_low_to_high():
    depths = [e.settings["max_depth"] for e in examples()]
    assert (min(depths), max(depths)) == (1, 8)
    assert [e.settings for e in examples()] == [e.settings for e in examples()]

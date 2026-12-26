"""Bringing a model from MLflow, once for everybody."""

from pathlib import Path

import pytest

from nexus_blocks import _mlflow
from nexus_blocks.registry import BlockError


class Client:
    """While it downloads, ``meanwhile`` happens."""

    def __init__(self, booster, meanwhile=lambda: None) -> None:
        self.booster, self.meanwhile = booster, meanwhile

    def download_artifacts(self, _run_id, path, folder) -> None:
        place = Path(folder) / path
        place.mkdir()
        self.meanwhile()
        self.booster.save_model(place / "model.ubj")


def test_two_blocks_can_bring_the_same_model_at_once(storage, booster, monkeypatch):
    def the_other_one():
        monkeypatch.setattr(_mlflow, "client", lambda: Client(booster))
        _mlflow.load_booster("run-9")

    monkeypatch.setattr(_mlflow, "client", lambda: Client(booster, the_other_one))
    assert _mlflow.load_booster("run-9").num_features() == booster.num_features()
    assert [p.name for p in (storage / "models").iterdir()] == ["run-9"]


def test_a_download_that_fails_leaves_nothing_behind(storage, booster, monkeypatch):
    def fails():
        raise BlockError("MLflow refused")

    monkeypatch.setattr(_mlflow, "client", lambda: Client(booster, fails))
    with pytest.raises(BlockError):
        _mlflow.load_booster("run-9")
    assert list((storage / "models").iterdir()) == []

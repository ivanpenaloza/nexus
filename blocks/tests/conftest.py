from datetime import date

import pytest

from nexus_blocks.definition import run_pipeline

DAY = date(2026, 12, 24)
ABOUT = {
    "project": "cards",
    "key": "daily",
    "name": "Card default daily",
    "model": "card-default",
    "model_type": "binary",
}


@pytest.fixture
def storage(tmp_path, monkeypatch):
    monkeypatch.setenv("NEXUS_STORAGE_URL", f"file://{tmp_path}")
    monkeypatch.setenv("NEXUS_ENVIRONMENT", "local")
    monkeypatch.delenv("NEXUS_ORGANIZATION", raising=False)
    return tmp_path


@pytest.fixture(scope="session")
def booster():
    from nexus_seed.customers import customers
    from nexus_seed.training import train

    learned_from = customers(date(2026, 1, 1), date(2026, 5, 31), 3000, date(2025, 1, 1))
    return train(learned_from, {"max_depth": 2, "eta": 0.2}, rounds=30).booster


@pytest.fixture
def models(storage, booster):
    """Two versions whose files are already here, so nothing asks MLflow."""
    for run in ("run-2", "run-3"):
        folder = storage / "models" / run / "model"
        folder.mkdir(parents=True)
        booster.save_model(folder / "model.ubj")
    return {"2": {"run_id": "run-2"}, "3": {"run_id": "run-3"}}


@pytest.fixture
def run(storage, models):
    def go(definition, as_of=DAY, run_id="scheduled__2026-12-24", kind="binary"):
        return run_pipeline(
            definition,
            pipeline=ABOUT | {"model_type": kind},
            models=models,
            dag_id="nexus-d000001",
            run_id=run_id,
            as_of=as_of,
        )

    return go

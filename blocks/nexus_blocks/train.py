from __future__ import annotations

import tempfile
import time
from pathlib import Path

from nexus_blocks._mlflow import client, outside
from nexus_blocks.registry import BlockError, Config, Port, block, setting

FEWEST_EVENTS = 50


class TrainConfig(Config):
    max_depth: int = setting(4, "Questions per tree, at most", per_run=True, ge=1, le=12)
    eta: float = setting(
        0.05, "Learning rate", per_run=True, ge=0.005, le=0.5, description="Small steps are slower."
    )
    subsample: float = setting(0.8, "Share of customers per tree", per_run=True, ge=0.3, le=1)
    colsample_bytree: float = setting(0.8, "Share of columns per tree", per_run=True, ge=0.3, le=1)
    min_child_weight: int = setting(8, "Fewest customers in a leaf, about", ge=1, le=100)
    reg_lambda: float = setting(4, "Penalty for large answers", ge=0, le=100)
    trees: int = setting(400, "Trees, at most", per_run=True, ge=10, le=2000)


@block(
    "model.train",
    stage="train",
    label="Train",
    inputs={"features": Port()},
    outputs={"model": Port("model")},
    config=TrainConfig,
    memory_mb=1024,
)
def train_model(ctx, config: TrainConfig) -> None:
    """Trains XGBoost and records the run in MLflow, which gives the new version its number.

    One customer in five is kept apart, and training stops when they no longer improve.
    """
    from nexus_seed.customers import FEATURES, TARGET
    from nexus_seed.training import train

    frame = ctx.read("features")
    events = int(frame[TARGET].sum())
    if events < FEWEST_EVENTS:
        raise BlockError(f"Only {events} customers defaulted. A model needs {FEWEST_EVENTS}.")
    ctx.log(f"Learning from {len(frame):,} customers, {events:,} of whom defaulted")
    settings = config.model_dump(exclude={"trees"})
    began = time.time()
    trained = train(frame, settings, rounds=config.trees)
    auc = trained.history["val_auc"][trained.best_round]
    ctx.log(
        f"{trained.best_round + 1} trees in {time.time() - began:.0f} s, "
        f"AUC {auc:.1%} on the customers kept apart"
    )

    run_id, version = outside(lambda: _record(ctx, trained, frame, FEATURES, began))
    ctx.log(f"MLflow recorded the run and made version {version}")
    ctx.metric("version", "New version", version)
    ctx.metric("auc_apart", "AUC on customers kept apart", auc, unit="ratio")
    ctx.metric("trees", "Trees", trained.best_round + 1)
    ctx.write_model("model", run_id=run_id, version=version)


def _record(ctx, trained, frame, features, began: float) -> tuple[str, int]:
    import mlflow.xgboost
    from mlflow.entities import Metric, Param, RunTag
    from mlflow.models import infer_signature

    about, run = ctx.pipeline, ctx.spec["run"]
    link, start = client(), int(began * 1000)
    name = f"{about['project']}/{about['model']}"
    tags = {"nexus.project": about["project"], "nexus.model": about["model"]}
    experiment = link.get_experiment_by_name(name)
    experiment_id = (
        experiment.experiment_id if experiment else link.create_experiment(name, tags=tags)
    )
    made = link.create_run(
        experiment_id,
        start_time=start,
        run_name=f"{about['name']}, {ctx.as_of:%d %b %Y}",
        tags={
            "nexus.kind": "training",
            "nexus.pipeline": about["key"],
            "nexus.pipeline_run": run["run_id"],
            "nexus.best_step": str(trained.best_round),
        },
    )
    run_id = made.info.run_id
    metrics = [
        Metric(curve, value, start + step, step)
        for curve, values in trained.history.items()
        for step, value in enumerate(values)
    ]
    for at in range(0, len(metrics), 1000):  # MLflow accepts 1,000 values at a time
        link.log_batch(run_id, metrics=metrics[at : at + 1000])
    first, last = frame["scored_on"].min(), frame["scored_on"].max()
    settings = trained.params | {
        "customers": trained.customers,
        "features": ", ".join(features),
        "trained_on": f"{first} to {last}",
    }
    link.log_batch(
        run_id,
        params=[Param(key, str(value)) for key, value in settings.items()],
        tags=[RunTag("nexus.created_by", ctx.spec["run"].get("requested_by") or "schedule")],
    )
    link.log_dict(run_id, trained.importance(), "importance.json")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "model"
        sample = frame[features].head(5)
        mlflow.xgboost.save_model(
            trained.booster,
            path,
            signature=infer_signature(sample, trained.score(sample).to_numpy()),
            pip_requirements=["xgboost-cpu==3.5.0"],
        )
        link.log_artifacts(run_id, str(path), "model")
    registered = f"{about['project']}.{about['model']}"
    if not link.search_registered_models(f"name = '{registered}'"):
        link.create_registered_model(registered, tags=tags)
    version = link.create_model_version(
        registered,
        source=f"runs:/{run_id}/model",
        run_id=run_id,
        description=(
            f"XGBoost, {trained.best_round + 1} trees. Learned from {trained.customers:,} "
            f"customers, {first} to {last}, by the pipeline {about['name']}."
        ),
        tags={"nexus.pipeline": about["key"]},
    )
    link.set_terminated(run_id)
    return run_id, int(version.version)

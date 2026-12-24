"""Records the training runs in MLflow: settings, one value per tree, and the model file.

Nexus does not need this to work. If MLflow is not running, the next seed adds what is missing.
"""

import logging
import os
import tempfile
from pathlib import Path

from nexus_seed.customers import FEATURES, customers
from nexus_seed.story import MODEL, PLANS, PROJECT, Plan, Story

EXPERIMENT = f"{PROJECT}/{MODEL}"
REGISTERED = f"{PROJECT}.{MODEL}"
MINUTE = 60_000  # MLflow counts time in milliseconds


def _client():
    # Set before MLflow is loaded: it reads them once.
    os.environ.setdefault("MLFLOW_HTTP_REQUEST_MAX_RETRIES", "1")
    os.environ.setdefault("MLFLOW_HTTP_REQUEST_TIMEOUT", "20")
    os.environ.setdefault("MLFLOW_DISABLE_TELEMETRY", "true")
    os.environ.setdefault("MLFLOW_ENABLE_ARTIFACTS_PROGRESS_BAR", "false")
    os.environ.setdefault("MLFLOW_SUPPRESS_PRINTING_URL_TO_STDOUT", "true")
    from mlflow import MlflowClient

    logging.getLogger("mlflow").setLevel(logging.ERROR)

    return MlflowClient()


def record(story: Story, say=print) -> int:
    """Add the versions MLflow does not have yet; the answer is how many were added."""
    client = _client()
    tags = {"nexus.project": PROJECT, "nexus.model": MODEL, "nexus.model_type": "binary"}
    experiment = client.get_experiment_by_name(EXPERIMENT)
    if experiment is None:
        experiment_id = client.create_experiment(EXPERIMENT, tags=tags)
    else:
        experiment_id = experiment.experiment_id
        if experiment.lifecycle_stage == "deleted":  # MLflow keeps the name of a deleted one
            client.restore_experiment(experiment_id)
    if not client.search_registered_models(f"name = '{REGISTERED}'"):
        client.create_registered_model(REGISTERED, tags=tags)
    known = {int(v.version) for v in client.search_model_versions(f"name = '{REGISTERED}'")}
    missing = [plan for plan in PLANS if plan.version > max(known, default=0)]
    for plan in missing:
        _record_version(client, experiment_id, story, plan)
        say(f"  MLflow: version {plan.version} recorded with its learning curve")
    return len(missing)


def _record_version(client, experiment_id: str, story: Story, plan: Plan) -> None:
    import mlflow.xgboost
    from mlflow.entities import Metric, Param, RunTag
    from mlflow.models import infer_signature

    trained = story.trained(plan)
    first, last = story.training_months(plan)
    start = int(story.trained_at(plan).timestamp() * 1000)
    run = client.create_run(
        experiment_id,
        start_time=start,
        run_name=f"version {plan.version}",
        tags={"nexus.kind": "training", "nexus.seed": "true"},
    )
    run_id = run.info.run_id
    params = trained.params | {
        "customers": trained.customers,
        "features": ", ".join(FEATURES),
        "trained_on": f"{first} to {last}",
    }
    curves = [
        Metric(name, value, start + step * 1000, step)
        for name, values in trained.history.items()
        for step, value in enumerate(values)
    ]
    best = {f"best_{name}": values[trained.best_round] for name, values in trained.history.items()}
    curves += [Metric(name, value, start + MINUTE, 0) for name, value in best.items()]
    for begin in range(0, len(curves), 1000):  # MLflow accepts 1,000 values at a time
        client.log_batch(run_id, metrics=curves[begin : begin + 1000])
    client.log_batch(
        run_id,
        params=[Param(name, str(value)) for name, value in params.items()],
        tags=[RunTag("nexus.best_step", str(trained.best_round))],
    )
    client.log_dict(run_id, trained.importance(), "importance.json")
    with tempfile.TemporaryDirectory() as folder:
        example = customers(first.first, last.last, 5, story.steady_until)
        path = Path(folder) / "model"
        mlflow.xgboost.save_model(
            trained.booster,
            path,
            signature=infer_signature(example[FEATURES], trained.score(example).to_numpy()),
            pip_requirements=["xgboost-cpu==3.5.0"],
        )
        client.log_artifacts(run_id, str(path), "model")
    client.create_model_version(
        REGISTERED,
        source=f"runs:/{run_id}/model",
        run_id=run_id,
        description=story.notes(plan),
        tags={"nexus.seed": "true"},
    )
    client.set_terminated(run_id, end_time=start + 5 * MINUTE)


def remove() -> None:
    """Take the sample model out of MLflow. Its runs stay hidden until they are cleaned there."""
    client = _client()
    if client.search_registered_models(f"name = '{REGISTERED}'"):
        client.delete_registered_model(REGISTERED)
    experiment = client.get_experiment_by_name(EXPERIMENT)
    if experiment and experiment.lifecycle_stage == "active":
        for run in client.search_runs([experiment.experiment_id], max_results=1000):
            client.delete_run(run.info.run_id)
        client.delete_experiment(experiment.experiment_id)

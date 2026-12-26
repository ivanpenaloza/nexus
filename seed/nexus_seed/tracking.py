"""Records the training runs in MLflow: settings, one value per tree, and the model file.

Nexus does not need this to work. If MLflow is not running, the next seed adds what is missing.
"""

import logging
import os
import tempfile
from pathlib import Path

from nexus_seed.customers import FEATURES, customers
from nexus_seed.story import (
    LEARNED_FROM,
    MODEL,
    PLANS,
    PROJECT,
    Month,
    Plan,
    Story,
    at,
    examples,
    file_of,
)
from nexus_seed.training import DEFAULTS, Trained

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


def record(story: Story, say=print) -> dict[int, str]:
    """Add what MLflow does not have yet; the answer is the run that made each version."""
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

    made = _versions(client)
    _hide_earlier(client, experiment_id, set(made.values()), file_of(story.last))
    for plan in PLANS:
        if plan.version > max(made, default=0):
            _record_version(client, experiment_id, story, plan)
            say(f"  MLflow: version {plan.version} recorded with its learning curve")
        elif plan.version in made:
            _complete(client, made[plan.version], story, plan)
    _record_examples(client, experiment_id, story, say)
    return _versions(client)


def _versions(client) -> dict[int, str]:
    found = client.search_model_versions(f"name = '{REGISTERED}'")
    return {int(v.version): v.run_id for v in found}


def _hide_earlier(client, experiment_id: str, made: set[str], file: str) -> None:
    """Restoring an experiment brings back the runs of every earlier seed: hide those again."""
    ours = "tags.`nexus.seed` = 'true'"
    for run in client.search_runs([experiment_id], ours, max_results=1000):
        tags = run.data.tags
        is_example = tags.get("nexus.kind") == "example"
        is_current = tags.get("nexus.measured_on") == file if is_example else False
        if not is_current and run.info.run_id not in made:
            client.delete_run(run.info.run_id)


def _settings(trained: Trained, months: tuple[Month, Month]) -> dict:
    return trained.params | {
        "customers": trained.customers,
        "features": ", ".join(FEATURES),
        "trained_on": f"{months[0]} to {months[1]}",
    }


def _complete(client, run_id: str, story: Story, plan: Plan) -> None:
    """Runs recorded before every setting was written down get the ones they lack."""
    known = client.get_run(run_id).data.params
    if DEFAULTS.keys() <= known.keys():
        return
    settings = _settings(story.trained(plan), story.training_months(plan))
    _log_settings(client, run_id, {k: v for k, v in settings.items() if k not in known})


def _log_settings(client, run_id: str, settings: dict, tags: dict | None = None) -> None:
    from mlflow.entities import Param, RunTag

    client.log_batch(
        run_id,
        params=[Param(name, str(value)) for name, value in settings.items()],
        tags=[RunTag(name, value) for name, value in (tags or {}).items()],
    )


def _log_curves(client, run_id: str, trained: Trained, start: int, results: dict) -> None:
    """One value per tree of each curve, and the single values."""
    from mlflow.entities import Metric

    metrics = [
        Metric(name, value, start + step * 1000, step)
        for name, values in trained.history.items()
        for step, value in enumerate(values)
    ]
    best = {f"best_{name}": values[trained.best_round] for name, values in trained.history.items()}
    metrics += [Metric(name, value, start + MINUTE, 0) for name, value in (best | results).items()]
    for begin in range(0, len(metrics), 1000):  # MLflow accepts 1,000 values at a time
        client.log_batch(run_id, metrics=metrics[begin : begin + 1000])


def _record_examples(client, experiment_id: str, story: Story, say) -> None:
    """Runs that only tried settings. All were measured on the last month evaluated in Nexus."""
    found = client.search_runs([experiment_id], "tags.`nexus.kind` = 'example'", max_results=1000)
    known = {run.data.tags["nexus.example"] for run in found if run.info.status == "FINISHED"}
    missing = [e for e in examples() if str(e.number) not in known]
    months = tuple(story.last.plus(back) for back in LEARNED_FROM)
    first = int(at(story.last.known_on, 8).timestamp() * 1000)
    for example in missing:
        trained = story.tried(example)
        start = first + example.number * 10 * MINUTE
        run = client.create_run(
            experiment_id,
            start_time=start,
            run_name=f"Run {example.number}",
            tags={
                "nexus.kind": "example",
                "nexus.seed": "true",
                "nexus.example": str(example.number),
                "nexus.measured_on": file_of(story.last),
                "nexus.best_step": str(trained.best_round),
            },
        )
        run_id = run.info.run_id
        results = {f"test/{name}": value for name, value in story.measured(trained).items()}
        _log_curves(client, run_id, trained, start, results)
        _log_settings(client, run_id, _settings(trained, months))
        client.set_terminated(run_id, end_time=start + 5 * MINUTE)
    if missing:
        say(f"  MLflow: {len(missing)} example runs recorded, each with other settings")


def _record_version(client, experiment_id: str, story: Story, plan: Plan) -> None:
    import mlflow.xgboost
    from mlflow.models import infer_signature

    trained = story.trained(plan)
    first, last = story.training_months(plan)
    start = int(story.trained_at(plan).timestamp() * 1000)
    run = client.create_run(
        experiment_id,
        start_time=start,
        run_name=f"Version {plan.version}",
        tags={"nexus.kind": "training", "nexus.seed": "true"},
    )
    run_id = run.info.run_id
    _log_curves(client, run_id, trained, start, {})
    tags = {"nexus.best_step": str(trained.best_round)}
    _log_settings(client, run_id, _settings(trained, (first, last)), tags)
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
    for name in (EXPERIMENT, f"{EXPERIMENT}/evaluations"):
        experiment = client.get_experiment_by_name(name)
        if experiment is None or experiment.lifecycle_stage != "active":
            continue
        for run in client.search_runs([experiment.experiment_id], max_results=1000):
            client.delete_run(run.info.run_id)
        client.delete_experiment(experiment.experiment_id)

"""The pipelines people can create from the screen, ready to publish."""

from __future__ import annotations

from typing import Any

Definition = dict[str, Any]
SAMPLE_CHECKS = [
    {"kpi": "ks", "operator": ">=", "threshold": 0.35},
    {"kpi": "auc", "operator": ">=", "threshold": 0.75},
]


def _step(id: str, block: str, title: str, at: tuple[int, float], **config: Any) -> dict[str, Any]:
    return {"id": id, "block": block, "title": title, "config": config, "at": list(at)}


def _connect(*pairs: str) -> list[dict[str, str]]:
    return [dict(zip(("from", "to"), pair.split(" > "), strict=True)) for pair in pairs]


def scoring(
    version: int,
    baseline: int | None = None,
    *,
    extract: dict[str, Any] | None = None,
    checks: list[dict[str, Any]] | None = None,
) -> Definition:
    """Score the customers of the day; with a baseline, both versions side by side."""
    limits = SAMPLE_CHECKS if checks is None else checks
    middle = 0 if baseline is None else 0.5
    steps = [
        _step("extract", "extract.sample@1", "Extract", (0, middle), **(extract or {})),
        _step("features", "features.standard@1", "Features", (1, middle)),
        _step("score_new", "score.batch@1", f"Score version {version}", (2, 0), version=version),
        _step(
            "evaluate",
            "evaluate.report@1",
            "Evaluate",
            (3, middle),
            checks=limits,
            baseline=f"version {baseline}" if baseline else "",
        ),
        _step("check_limits", "check.run@1", "Check limits", (4, middle)),
    ]
    connections = _connect(
        "extract.records > features.records",
        "extract.known > features.known",
        "features.features > score_new.records",
        "features.known_features > score_new.known",
        "score_new.scored > evaluate.scored",
        "score_new.known_scored > evaluate.known",
        "evaluate.report > check_limits.report",
    )
    if baseline is not None:
        title = f"Score version {baseline}"
        steps.insert(3, _step("score_production", "score.batch@1", title, (2, 1), version=baseline))
        connections += _connect(
            "features.features > score_production.records",
            "features.known_features > score_production.known",
            "score_production.known_scored > evaluate.base_known",
        )
    return {"steps": steps, "connections": connections}


def training(
    *, learning: dict[str, Any] | None = None, checks: list[dict[str, Any]] | None = None
) -> Definition:
    """Train a new version and evaluate it on customers it never saw."""
    limits = SAMPLE_CHECKS if checks is None else checks
    return {
        "steps": [
            _step("extract", "extract.learning@1", "Extract", (0, 0), **(learning or {})),
            _step("features", "features.standard@1", "Features", (1, 0)),
            _step("train", "model.train@1", "Train", (2, 0)),
            _step("score_new", "score.batch@1", "Score", (3, 0)),
            _step(
                "evaluate",
                "evaluate.report@1",
                "Evaluate",
                (4, 0),
                checks=limits,
                save_evaluation="every run",
            ),
            _step("check_limits", "check.run@1", "Check limits", (5, 0)),
        ],
        "connections": _connect(
            "extract.records > features.records",
            "extract.known > features.known",
            "features.features > train.features",
            "train.model > score_new.model",
            "features.known_features > score_new.known",
            "score_new.known_scored > evaluate.known",
            "evaluate.report > check_limits.report",
        ),
    }


def repeat_evaluation(
    *,
    file: str,
    filename: str,
    columns: dict[str, Any],
    options: dict[str, Any],
    segments: list[str],
    checks: list[dict[str, Any]],
) -> Definition:
    """Evaluate an uploaded file again, for any kind of model."""
    needs = {c for v in columns.values() if v for c in (v if isinstance(v, list) else [v])}
    return {
        "steps": [
            _step(
                "extract",
                "extract.file@1",
                "Extract",
                (0, 0),
                file=file,
                name=filename,
                needs=sorted(needs | set(segments)),
            ),
            _step(
                "evaluate",
                "evaluate.report@1",
                "Evaluate",
                (1, 0),
                columns=columns,
                options=options,
                segments=segments,
                checks=checks,
                save_evaluation="every run",
            ),
            _step("check_limits", "check.run@1", "Check limits", (2, 0)),
        ],
        "connections": _connect(
            "extract.known > evaluate.known", "evaluate.report > check_limits.report"
        ),
    }


def cleaning() -> Definition:
    """Bronze to silver. One for all the tables of a project: each run is about one file."""
    return {"steps": [_step("clean", "data.clean@1", "Clean", (0, 0))], "connections": []}


def joining(
    name: str,
    base: str,
    tables: list[dict[str, Any]],
    *,
    columns: list[str] | None = None,
    least_found: float = 50,
) -> Definition:
    """Silver to gold: a table made from others."""
    about = {"name": name, "base": base, "columns": columns or [], "tables": tables}
    join = _step("join", "data.join@1", "Join", (0, 0), **about, least_found=least_found)
    return {"steps": [join], "connections": []}


def training_set(features: str, outcomes: str, **settings: Any) -> Definition:
    """Gold and what happened later: the records that a model learns from."""
    about = {"features": features, "outcomes": outcomes, **settings}
    make = _step("prepare", "data.training_set@1", "Training set", (0, 0), **about)
    return {"steps": [make], "connections": []}

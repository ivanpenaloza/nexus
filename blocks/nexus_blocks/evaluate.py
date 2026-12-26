from __future__ import annotations

from typing import Any, Literal

from nexus_blocks.registry import BlockError, Config, Port, block, setting

SAMPLE_COLUMNS = {
    "prediction": "score",
    "target": "defaulted",
    "id": "account_id",
    "region": "state_code",
    "latitude": "latitude",
    "longitude": "longitude",
}
HEADLINE = 4


class EvaluateConfig(Config):
    columns: dict[str, Any] = setting(SAMPLE_COLUMNS, "Which column is which")
    options: dict[str, Any] = setting({"threshold": 0.2}, "Options of the KPIs")
    segments: list[str] = setting(["state", "card"], "Split by")
    checks: list[dict[str, Any]] = setting([], "Limits of the KPIs")
    max_shift: float = setting(0.1, "Score shift, at most", per_run=True, ge=0, le=5)
    baseline: str = setting("", "Compared with")
    save_evaluation: Literal["never", "every run"] = setting(
        "never", "Save it as an evaluation of the project", per_run=True
    )


@block(
    "evaluate.report",
    stage="evaluate",
    label="Evaluate",
    inputs={
        "known": Port(),
        "scored": Port(optional=True),
        "base_known": Port(optional=True),
    },
    outputs={"report": Port("report")},
    config=EvaluateConfig,
    memory_mb=1024,
)
def report(ctx, config: EvaluateConfig) -> None:
    """Calculates the KPIs with the records whose outcome is known.

    When it also gets today's scores it measures how far they moved, and when it gets another
    version scored on the same records it compares both.
    """
    from nexus_kpi import evaluate

    kind = ctx.pipeline["model_type"]
    known = ctx.read("known")
    try:
        found = evaluate(
            known,
            kind,
            config.columns,
            options=config.options,
            segments=[s for s in config.segments if s in known.columns],
            checks=config.checks,
        )
    except ValueError as wrong:
        raise BlockError(f"The KPIs cannot be calculated: {wrong}.") from wrong
    ctx.log(f"KPIs of {found['rows']:,} records whose outcome is known")
    limits = {check["kpi"]: check for check in found["checks"]}
    for at, kpi in enumerate(found["kpis"]):
        limit = limits.get(kpi["name"])
        if at >= HEADLINE and not limit:
            continue
        bound = {}
        if limit:
            side = "at_least" if limit["operator"].startswith(">") else "at_most"
            bound = {side: limit["threshold"]}
        ctx.metric(kpi["name"], kpi["label"], kpi["value"], unit=kpi["unit"], **bound)

    if ctx.has("scored"):
        shift = score_shift(known[config.columns["prediction"]], ctx.read("scored")["score"])
        ctx.metric(
            "score_shift", "Score shift", round(shift, 4), at_most=config.max_shift, track=True
        )
        ctx.log(f"Score shift {shift:.3f}, the limit is {config.max_shift:g}")
    comparison = _compare(ctx, config, found, kind) if ctx.has("base_known") else None
    ctx.write_report("report", {**found, "comparison": comparison})
    if config.save_evaluation == "every run":
        ctx.extra["evaluation"] = {
            "records": ctx.output_of("known")["key"],
            "report": ctx.outputs["report"]["key"],
            "columns": config.columns,
            "options": config.options,
            "segments": config.segments,
            "checks": config.checks,
            "days": _days(known),
        }
        ctx.log("The project keeps this as an evaluation")


def _compare(ctx, config: EvaluateConfig, found: dict, kind: str) -> list[dict]:
    from nexus_kpi.evaluate import prepare, values_of

    other = values_of(prepare(ctx.read("base_known"), kind, config.columns, config.options), kind)
    ctx.log(f"Compared with {config.baseline or 'the other version'} on the same records")
    return [
        {
            **{k: kpi[k] for k in ("name", "label", "value", "unit", "higher_is_better")},
            "baseline": other.get(kpi["name"]),
        }
        for kpi in found["kpis"]
    ]


def _days(known) -> list[str] | None:
    if "scored_on" not in known.columns:
        return None
    return [str(known["scored_on"].min()), str(known["scored_on"].max())]


def score_shift(before, now, groups: int = 10) -> float:
    """Population stability index: 0 when both have the same scores, above 0.25 is a large move."""
    import numpy as np

    cuts = np.unique(np.quantile(before, np.linspace(0, 1, groups + 1)[1:-1]))
    one = np.bincount(np.searchsorted(cuts, before), minlength=len(cuts) + 1) / len(before)
    two = np.bincount(np.searchsorted(cuts, now), minlength=len(cuts) + 1) / len(now)
    one, two = (np.clip(share, 1e-4, None) for share in (one, two))
    return float(((two - one) * np.log(two / one)).sum())

from __future__ import annotations

from nexus_blocks.registry import BlockError, Config, Port, block, setting


class CheckConfig(Config):
    stop: bool = setting(False, "Fail the run when a limit is not met", per_run=True)


@block(
    "check.run",
    stage="check",
    label="Check limits",
    inputs={"report": Port("report")},
    config=CheckConfig,
)
def check(ctx, config: CheckConfig) -> None:
    """Puts every number of this run beside its limit. It decides nothing by itself."""
    rules = []
    for before in ctx.results_before():
        for name, metric in before["metrics"].items():
            if metric["at_least"] is None and metric["at_most"] is None:
                continue
            value = metric["value"]
            met = value is not None and (
                value >= metric["at_least"]
                if metric["at_least"] is not None
                else value <= metric["at_most"]
            )
            rules.append({"name": name, "step": before["step"], "met": bool(met), **metric})
    for rule in rules:
        side = "at least" if rule["at_least"] is not None else "at most"
        limit = rule["at_least"] if rule["at_least"] is not None else rule["at_most"]
        value, limit = (_show(number, rule["unit"]) for number in (rule["value"], limit))
        level = "INFO" if rule["met"] else "WARN"
        ctx.log(f"{rule['label']}: {value}, {side} {limit}", level)
    met = sum(rule["met"] for rule in rules)
    ctx.metric("limits_met", "Limits met", f"{met} of {len(rules)}")
    ctx.extra["rules"] = rules
    if config.stop and met < len(rules):
        missed = ", ".join(rule["label"] for rule in rules if not rule["met"])
        raise BlockError(f"These limits were not met: {missed}.")


def _show(value, unit: str) -> str:
    if value is None:
        return "no value"
    return f"{value:.1%}" if unit in ("ratio", "percent") else f"{value:g}"

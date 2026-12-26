"""Invented card customers, until pipelines can read the bank's own tables."""

from __future__ import annotations

import os
from datetime import date, timedelta

from nexus_blocks.registry import BlockError, Config, Port, block, setting

OUTCOME_DAYS = 90  # a default is known 90 days after the customer was scored
COHORT_DAYS = 30  # one day has too few defaults for a KPI, so 30 days are measured together
STEADY_DAYS = 600


class DailyConfig(Config):
    rows: int = setting(4000, "Customers in a day, about", ge=200, le=50_000)
    max_no_state: float = setting(
        5, "Rows without a state, at most", unit="%", per_run=True, ge=0, le=100
    )
    complete_min: float = setting(
        97, "Complete rows, at least", unit="%", per_run=True, ge=0, le=100
    )
    gaps_on: list[date] = setting([], "Days when the sample file arrives with gaps")
    steady_until: date | None = setting(None, "The invented customers do not change until")


class LearningConfig(Config):
    customers: int = setting(8000, "Customers to learn from", per_run=True, ge=1000, le=60_000)
    months: int = setting(5, "Months to learn from", per_run=True, ge=1, le=24)
    steady_until: date | None = setting(None, "The invented customers do not change until")


@block(
    "extract.sample",
    stage="extract",
    label="Extract",
    outputs={"records": Port(), "known": Port()},
    config=DailyConfig,
)
def daily(ctx, config: DailyConfig) -> None:
    """Takes the customers of the day before, and those whose 90 days have just passed.

    Stops the run when too many rows have no state or are not complete.
    """
    _only_samples()
    from nexus_seed.customers import customers

    yesterday = ctx.as_of - timedelta(days=1)
    steady = _steady(ctx, config)
    weekday = [1.04, 1.02, 1.0, 1.01, 1.06, 0.93, 0.88][yesterday.weekday()]
    rows = int(config.rows * weekday) + yesterday.toordinal() * 37 % 90
    ctx.log(f"Reading the statements closed on {yesterday:%d %b %Y}")
    records = customers(yesterday, yesterday, rows, steady).drop(columns=["defaulted"])
    records = _with_gaps(records, yesterday, broken=ctx.as_of in config.gaps_on)
    ctx.log(f"{len(records):,} rows, {len(records.columns)} columns")

    _check_states(ctx, records, config.max_no_state)
    complete = float(records.notna().all(axis=1).mean())
    ctx.metric(
        "complete_rows",
        "Complete rows",
        complete,
        unit="ratio",
        at_least=config.complete_min / 100,
        track=True,
    )
    if complete < config.complete_min / 100:
        raise BlockError(
            f"Only {complete:.1%} of the rows are complete, and the limit is "
            f"{config.complete_min:g}%.",
            setting="complete_min",
            share=complete,
            limit=config.complete_min / 100,
            rows=len(records),
        )

    known = _cohort(ctx.as_of, rows=6000, steady=steady)
    ctx.log(
        f"{len(known):,} customers scored {known['scored_on'].min()} to "
        f"{known['scored_on'].max()}: their 90 days have passed"
    )
    ctx.metric("rows", "Rows", len(records))
    ctx.write("records", records)
    ctx.write("known", known)


@block(
    "extract.learning",
    stage="extract",
    label="Extract",
    outputs={"records": Port(), "known": Port()},
    config=LearningConfig,
)
def learning(ctx, config: LearningConfig) -> None:
    """Takes past customers to learn from, and later ones, never seen, to measure the result."""
    _only_samples()
    from nexus_seed.customers import customers

    steady = _steady(ctx, config)
    last = ctx.as_of - timedelta(days=OUTCOME_DAYS + COHORT_DAYS + 1)
    first = last - timedelta(days=round(config.months * 30.4) - 1)
    ctx.log(f"Reading the customers scored {first:%d %b %Y} to {last:%d %b %Y}")
    records = customers(first, last, config.customers, steady)
    known = _cohort(ctx.as_of, rows=12_000, steady=steady)
    ctx.log(f"{len(records):,} customers to learn from, {len(known):,} later ones to measure with")
    ctx.metric("rows", "Customers to learn from", len(records))
    ctx.write("records", records)
    ctx.write("known", known)


def _only_samples() -> None:
    if os.environ.get("NEXUS_ENVIRONMENT") not in ("local", "dev"):
        raise BlockError("Invented customers are only for local and dev.")


def _steady(ctx, config) -> date:
    return config.steady_until or ctx.as_of - timedelta(days=STEADY_DAYS)


def _cohort(as_of: date, rows: int, steady: date):
    from nexus_seed.customers import customers

    last = as_of - timedelta(days=OUTCOME_DAYS + 1)
    return customers(last - timedelta(days=COHORT_DAYS - 1), last, rows, steady)


def _with_gaps(records, day: date, broken: bool):
    """Real files have holes: a few rows without income or state, and many on a bad day."""
    import numpy as np

    r = np.random.default_rng([20262, day.toordinal()])
    channel = r.choice(["Mobile app", "Branch", "Phone"], len(records), p=[0.62, 0.27, 0.11])
    records = records.assign(channel=channel)
    records.loc[r.random(len(records)) < r.uniform(0.002, 0.012), "monthly_income"] = np.nan
    lost = np.full(len(records), r.uniform(0.001, 0.009))
    if broken:
        lost = np.where(channel == "Mobile app", 0.24, 0.05)
    records.loc[r.random(len(records)) < lost, ["state", "state_code"]] = None
    return records


def _check_states(ctx, records, limit: float) -> None:
    missing = records["state"].isna()
    share = float(missing.mean())
    ctx.metric("no_state", "Rows without a state", share, unit="ratio", at_most=limit / 100)
    if share <= limit / 100:
        ctx.log(f"Data check: {missing.sum()} rows have no state, {share:.1%} of all")
        return
    parts = records.loc[missing, "channel"].value_counts()
    for channel, rows in parts.items():
        ctx.log(f"{rows} rows without a state came from: {channel}", "WARN")
    raise BlockError(
        f"{missing.sum():,} of {len(records):,} rows ({share:.1%}) have no state. "
        f"The limit is {limit:g}%.",
        setting="max_no_state",
        measure="Rows without a state",
        share=share,
        limit=limit / 100,
        rows=len(records),
        parts=[{"label": str(name), "rows": int(rows)} for name, rows in parts.items()],
    )

"""The data of the sample: files in bronze, clean in silver, joined in gold, and a training set.

Each file really goes through the same blocks that Airflow runs, on the day of the story when it
arrived. Everything about a file is written in one transaction, so the Nexus that is running never
sees a run that is still to do.
"""

from contextlib import redirect_stdout
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from io import BytesIO, StringIO

import numpy as np
import pandas as pd
from nexus_api import clock, tables
from nexus_api.models import BlockRun, Dataset, Model, Pipeline, PipelineRun, Project
from nexus_api.pipelines import collect, publish
from nexus_api.routers.datasets import SharedIn, TrainingIn
from nexus_blocks.definition import run_pipeline
from nexus_blocks.rules import Rules
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_seed import seed
from nexus_seed.pipelines import move
from nexus_seed.story import MODEL, OUTCOME_DAYS, Month, Story

ACCOUNTS, BUREAU, OUTCOMES = "Card accounts", "Credit bureau", "Missed payments"
FEATURES = "Card features"
MONTHS = 15  # of history, until the last month that ended
CUSTOMERS = 2_500
BAD = 0.012  # of the rows of a normal file
SECONDS = {"clean": 2.1, "join": 2.6, "prepare": 3.4}


def _columns(**kinds: str) -> list[dict]:
    named = {"customer_id": "id", "month_end": "day"} | kinds
    return [{"name": name, "kind": kind, "required": name in KEY} for name, kind in named.items()]


KEY = ("customer_id", "month_end")
SAME = {"key": list(KEY), "day": "month_end", "adds": True}
TABLES = {
    ACCOUNTS: (
        "How each customer used the card, at the end of each month.",
        {
            "columns": _columns(
                phone="personal",
                credit_limit="number",
                card_use="number",
                payment_ratio="number",
                late_payments_6m="whole",
                months_as_customer="whole",
            )
        },
    ),
    BUREAU: (
        "What the credit bureau says of each customer. It arrives five days after the month ends.",
        {
            "columns": _columns(bureau_score="whole", enquiries_6m="whole"),
            "known_after": 5,
        },
    ),
    OUTCOMES: (
        f"Whether each customer missed three payments in the next {OUTCOME_DAYS} days.",
        {
            "columns": _columns(defaulted="yes_no"),
            "known_after": OUTCOME_DAYS,
            "outcome": "defaulted",
        },
    ),
}


def rules_of(table: str) -> Rules:
    found = Rules(**SAME, **TABLES[table][1])
    limits = {"card_use": (0, 1), "payment_ratio": (0, 1), "bureau_score": (300, 900)}
    for column in found.columns:
        if column.name in limits:
            column.least, column.most = limits[column.name]
    return found


def panel(last: Month, customers: int = CUSTOMERS, months: int = MONTHS) -> pd.DataFrame:
    """The same invented customers, month after month, with what happened to them later."""
    r = np.random.default_rng([20262, customers])
    limit = np.exp(r.normal(10.3, 0.65, customers)).clip(5_000, 300_000).round(-3)
    use, paid = r.beta(1.6, 2.2, customers), r.beta(1.2, 3, customers)
    bureau, since = r.normal(655, 58, customers), r.gamma(2, 26, customers).round()
    made = []
    for back in range(1 - months, 1):
        month = last.plus(back)
        use = np.clip(use + r.normal(0.002, 0.06, customers), 0, 1)
        paid = np.clip(paid + r.normal(-0.001, 0.05, customers), 0, 1)
        bureau = np.clip(bureau + r.normal(0, 9, customers), 400, 850)
        late, enquiries = r.poisson(0.2 + 0.8 * use), r.poisson(1.1, customers)
        risk = -3.6 + 1.6 * (use - 0.42) + 0.6 * late - 1.4 * (paid - 0.28)
        risk += -0.010 * (bureau - 655) + 0.18 * (enquiries - 1)
        made.append(
            pd.DataFrame(
                {
                    "customer_id": [f"SMP-{n:06d}" for n in range(customers)],
                    "month_end": month.last.isoformat(),
                    "phone": [f"00 0000 {n:04d}" for n in range(customers)],
                    "credit_limit": limit,
                    "card_use": use.round(4),
                    "payment_ratio": paid.round(4),
                    "late_payments_6m": late,
                    "months_as_customer": (since + back + months).astype(int),
                    "bureau_score": bureau.round().astype(int),
                    "enquiries_6m": enquiries,
                    "defaulted": (r.random(customers) < 1 / (1 + np.exp(-risk))).astype(int),
                }
            )
        )
    return pd.concat(made, ignore_index=True)


def file_of(table: str, rows: pd.DataFrame, bad: float = BAD) -> bytes:
    """Some of its rows are wrong, as in any real file."""
    names = [column.name for column in rules_of(table).columns]
    frame = rows[names].astype(object).reset_index(drop=True)
    r = np.random.default_rng([7, len(frame)])
    wrong = r.permutation(len(frame))[: int(len(frame) * bad)]
    column = {ACCOUNTS: "card_use", BUREAU: "bureau_score", OUTCOMES: "defaulted"}[table]
    half = len(wrong) // 2
    frame.loc[wrong[:half], column] = "N/A"
    frame.loc[wrong[half:], column] = {ACCOUNTS: 7.5, BUREAU: 9999, OUTCOMES: "?"}[table]
    return frame.to_csv(index=False).encode()


# What happened, day by day ---------------------------------------------------------------


@dataclass(frozen=True)
class Arrival:
    """A file, or a training set when there is no table."""

    month: int  # 0 is the month of the story, -1 the one before
    day: int  # of that month
    table: str | None = None
    first: int = 0  # the months inside: 0 is the last that ended, -1 the one before
    last: int = 0
    bad: float = BAD


@dataclass(frozen=True)
class Plan:
    arrivals: list[Arrival]
    customers: int = CUSTOMERS
    months: int = MONTHS


START = 1 - MONTHS
SAMPLE = Plan(
    [
        Arrival(-2, 3, OUTCOMES, START, -5),
        Arrival(-2, 3, ACCOUNTS, START, -2),
        Arrival(-2, 6, BUREAU, START, -2),
        Arrival(-2, 7),
        Arrival(-1, 3, OUTCOMES, -4, -4),
        Arrival(-1, 3, ACCOUNTS, -1, -1),
        Arrival(-1, 6, BUREAU, -1, -1),
        Arrival(-1, 7),
        Arrival(0, 3, ACCOUNTS),
        # Many rows of the newest file are wrong, so the last good version stays in use.
        Arrival(0, 6, BUREAU, bad=0.09),
    ]
)
# One file of each, and no training set: the person can prepare it.
PRACTICE = Plan(
    [
        Arrival(0, 3, OUTCOMES, START, -4, bad=0),
        Arrival(0, 3, ACCOUNTS, START),
        Arrival(0, 6, BUREAU, START),
    ],
    customers=1_200,
)


def timetable(plan: Plan, as_of: date, now: datetime) -> list[tuple[datetime, Arrival]]:
    """When each thing happened: one after the other, and never in the future."""
    this_month = Month(as_of.replace(day=1))
    latest = min(datetime.combine(as_of, time(16), UTC), now - timedelta(minutes=30))
    found = []
    for minutes, one in enumerate(plan.arrivals):
        day = this_month.plus(one.month).first + timedelta(days=one.day - 1)
        moment = min(datetime.combine(day, time(15), UTC), latest)
        found.append((moment + timedelta(minutes=minutes), one))
    return found


def add(db: Session, story: Story, say=print) -> None:
    """The data of the big sample project, if it is not there yet."""
    project, seeded = seed.find(db)
    if has_tables(db, project):
        return
    untouched = not seed.used_by_people(db, project, seeded)
    seed.remove_files(project.key)  # of a seed that was cut short: Nexus knows none of them
    make(db, project, story.as_of, SAMPLE, by=seed.TRAINER)
    if untouched:
        seeded.last_audit_id = seed.last_line(db, project)
    db.commit()
    say("  the data is ready in bronze, silver and gold, with a training set")


def has_tables(db: Session, project: Project) -> bool:
    return (
        db.scalar(select(Dataset.id).where(Dataset.project_id == project.id).limit(1)) is not None
    )


def make(db: Session, project: Project, as_of: date, plan: Plan, by: str) -> None:
    """All of it, or nothing: whoever calls ends the transaction."""
    ended = Month(as_of.replace(day=1)).plus(-1)
    rows = panel(ended, plan.customers, plan.months)
    happened = timetable(plan, as_of, clock.now())
    with clock.pretend(happened[0][0] - timedelta(minutes=30)):
        found = {
            name: tables.create(db, project, name, about, rules_of(name), by)
            for name, (about, _) in TABLES.items()
        }
        base, other = found[ACCOUNTS].key, found[BUREAU].key
        about = "What a model can know of a customer at the end of a month."
        joined = SharedIn(name=FEATURES, base=base, tables=[{"table": other, "within": 40}])
        settings = joined.model_dump(exclude={"name", "description"})
        features = tables.create_shared(db, project, FEATURES, about, settings, by)
        db.flush()
    model = db.scalar(select(Model).where(Model.project_id == project.id, Model.key == MODEL))
    asked = TrainingIn(model=MODEL, features=features.key, outcomes=found[OUTCOMES].key)
    trainings = asked.model_dump(exclude={"model"})
    for moment, arrival in happened:
        with clock.pretend(moment):
            if arrival.table is None:
                tables.prepare_training(db, project, model, trainings, by)
            else:
                _upload(db, found[arrival.table], arrival, ended, rows, by)
            db.flush()
            _run_everything(db, project)


def _upload(
    db: Session, dataset: Dataset, arrival: Arrival, ended: Month, rows: pd.DataFrame, by: str
) -> None:
    first, last = ended.plus(arrival.first).first, ended.plus(arrival.last).last
    chosen = rows[rows["month_end"].between(first.isoformat(), last.isoformat())]
    content = BytesIO(file_of(arrival.table, chosen, arrival.bad))
    name = f"{dataset.key}-{ended.plus(arrival.last).first:%Y-%m}.csv"
    tables.upload(db, dataset, content, name, by)


def _run_everything(db: Session, project: Project) -> None:
    """The runs that Nexus asked for, and those that they start, one after the other."""
    asked = (
        select(PipelineRun)
        .join(Pipeline, Pipeline.id == PipelineRun.pipeline_id)
        .where(Pipeline.project_id == project.id, PipelineRun.state == "requested")
        .where(PipelineRun.trigger == "data")
        .order_by(PipelineRun.id)
        .limit(1)
    )
    moment = clock.now()
    while run := db.scalar(asked):
        with clock.pretend(moment):
            _run(db, run, moment)
            db.flush()
        moment = clock.aware(run.finished_at) + timedelta(seconds=2)


def _run(db: Session, run: PipelineRun, started: datetime) -> None:
    version = run.version
    with redirect_stdout(StringIO()):  # the blocks also print their log
        ended = run_pipeline(
            version.definition,
            pipeline=publish.about(version),
            models=version.models,
            dag_id=run.engine_id,
            run_id=f"sample-{run.number}",
            as_of=run.as_of,
            settings=run.settings,
            requested_by=run.requested_by,
        )
    run.started_at = at = started + timedelta(seconds=1)
    for block, code in ended.items():
        end = at + timedelta(seconds=SECONDS[block])
        result = move(run, block, 1, at, end)
        run.blocks.append(
            BlockRun(
                block=block,
                attempt=1,
                state="failed" if code else "succeeded",
                started_at=at,
                finished_at=end,
                result=result,
                message=(result["error"] or {}).get("message"),
            )
        )
        at = end
    run.finished_at = at + timedelta(seconds=0.5)
    run.state = "failed" if any(ended.values()) else "succeeded"
    collect.collect(db, run)

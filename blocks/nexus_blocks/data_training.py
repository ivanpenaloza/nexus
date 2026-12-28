"""Gold and what happened later: the records a model learns from, in three parts."""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from nexus_blocks import lake, tables
from nexus_blocks.registry import BlockError, Config, Port, block, setting
from nexus_blocks.rules import MOST_BAD_IN_A_DAY, SOME_ROWS

if TYPE_CHECKING:
    import numpy as np
    import pyarrow as pa

SPLITS = lake.SPLITS
UNUSED = -1
FEW_REPEAT = 0.01  # with fewer customers seen before, the test can use all the new ones
LEAST_ROWS = 50


class TrainingConfig(Config):
    features: str = setting("", "Table with the features, in gold")
    outcomes: str = setting("", "Table with what happened later, in silver")
    test_share: float = setting(20, "Newest rows kept for the test, about", unit="%", ge=5, le=50)
    test_customers: float = setting(
        25, "Customers kept for the test, if they repeat", unit="%", ge=5, le=50
    )
    validation_share: float = setting(
        15, "Customers to choose the best training", unit="%", ge=5, le=50
    )
    most_without: float = setting(2, "Rows without an outcome, at most", unit="%", ge=0, le=100)
    versions: dict[str, int] = setting({}, "Versions to read; Nexus says them in each run")


@block(
    "data.training_set",
    stage="data",
    label="Training set",
    outputs={split: Port() for split in SPLITS},
    config=TrainingConfig,
    memory_mb=1024,
)
def training_set(ctx, config: TrainingConfig) -> None:
    """Joins the features with what happened later, and separates training, validation and test.

    A customer is in only one part. The test has the newest days, and a gap before it as long as
    the outcome takes to be known: on the first day of the test, nobody knew it yet.
    """
    project, model = ctx.pipeline["project"], ctx.pipeline["model"]
    if not model:
        raise BlockError("A training set is for a model, and this pipeline has none.")
    features = tables.Table(
        "gold", project, config.features, config.versions.get(config.features, 0)
    )
    outcomes = tables.Table(
        "silver", project, config.outcomes, config.versions.get(config.outcomes, 0)
    )
    _check(features, outcomes)
    sources = [*features.sources(), *outcomes.sources()]
    recipe = lake.recipe_of(
        block="data.training_set@1",
        sources=sources,
        config=config.model_dump(exclude={"versions"}),
    )
    for source in sources:
        ctx.log(f"Reading {source['table']}, version {source['version']}")
    made, is_new = lake.write_next(
        "training",
        project,
        model,
        lambda draft: _write(ctx, draft, features, outcomes, config),
        recipe=recipe,
        sources=sources,
        id=features.id,
        id_key=features.about["id_key"],
        day=features.day,
        outcome=outcomes.about["outcome"],
        **tables.made_in(ctx),
    )
    if not is_new:
        ctx.log(f"Nothing changed since version {made.number}, so there is no new one")
    ctx.extra["parts"] = made.manifest["parts"]
    for split, about in made.manifest["parts"].items():
        first, last = about["days"]
        ctx.metric(f"{split}_rows", f"Rows of {split}", about["rows"], track=split == "train")
        ctx.log(
            f"{split}: {about['rows']:,} rows of {about['customers']:,} customers, "
            f"{first} to {last}"
        )
        ctx.publish(split, made, lake.split_file(split))


def _check(features: tables.Table, outcomes: tables.Table) -> None:
    if not outcomes.about.get("outcome"):
        raise BlockError(f"{outcomes.name} does not say what happened later.")
    tables.same_key(features, outcomes)
    if outcomes.about["outcome"] in features.names:
        raise BlockError(f"{features.name} already has {outcomes.about['outcome']}: the answer.")


# Which row goes where ---------------------------------------------------------------


@dataclass
class Where:
    """What decides the part of a row: its day and its customer, never its place in the file."""

    test_starts: int
    learn_until: int
    first: int
    last: int
    customers_repeat: bool
    test: float
    validation: float

    def part(self, days: np.ndarray, customers: np.ndarray, was_before: np.ndarray) -> np.ndarray:
        import numpy as np

        parts = np.full(len(days), UNUSED)
        if self.customers_repeat:
            for_test = customers < self.test
        else:
            for_test = ~was_before
        parts[(days >= self.test_starts) & for_test] = SPLITS.index("test")
        learns = days <= self.learn_until
        if self.customers_repeat:
            learns &= ~for_test
            customers = (customers - self.test) / (1 - self.test)
        validates = customers < self.validation
        parts[learns & validates] = SPLITS.index("validation")
        parts[learns & ~validates] = SPLITS.index("train")
        parts[(days < self.first) | (days > self.last)] = UNUSED
        return parts


def _write(ctx, draft, features, outcomes, config: TrainingConfig) -> lake.Version:
    where = _decide(ctx, features, outcomes, config)
    writers = [tables.Writer() for _ in SPLITS]
    counts = [_Count() for _ in SPLITS]
    adding = [draft.add(lake.split_file(split)) for split in SPLITS]
    with adding[0] as one, adding[1] as two, adding[2] as three:
        with writers[0].to(one), writers[1].to(two), writers[2].to(three):
            for group in range(tables.GROUPS):
                table, days, customers, was_before = _with_outcome(features, outcomes, group, where)
                parts = where.part(days, customers, was_before)
                for n in range(len(SPLITS)):
                    mine = table.filter(_mask(parts == n))
                    if mine.num_rows:
                        writers[n].add(mine)
                        counts[n].add(mine, days[parts == n], features, outcomes)
            _refuse_if_poor(counts)
    files = {file["name"]: file for file in draft.files}
    for n, split in enumerate(SPLITS):
        files[lake.split_file(split)]["rows"] = writers[n].rows
    unused = _say_unused(ctx, features, counts)
    return draft.finish(
        rows=sum(writer.rows for writer in writers),
        columns=writers[0].columns(*writers[1:]),
        parts={split: counts[n].out() for n, split in enumerate(SPLITS)},
        days=[tables.day_of(where.first), tables.day_of(where.last)],
        gap=outcomes.known_after,
        unused=unused,
    )


def _decide(ctx, features, outcomes, config: TrainingConfig) -> Where:
    """The days of the test, from the days that both tables have."""
    import numpy as np
    import pandas as pd

    rows = features.read([features.id, features.day])
    known = outcomes.read([outcomes.id, outcomes.day])
    tables.one_row_a_day(known, outcomes.name, outcomes.id, outcomes.day)
    days, later = (
        tables.as_days(rows.column(features.day)),
        tables.as_days(known.column(outcomes.day)),
    )
    first, last = max(days.min(), later.min()), min(days.max(), later.max())
    inside = (days >= first) & (days <= last)
    if not inside.any():
        raise BlockError(
            f"{features.name} and {outcomes.name} have no day in common, so there is nothing to "
            "learn from."
        )
    has = _same(rows, features, days, known, outcomes, later)
    without = float(1 - has[inside].mean())
    most = config.most_without / 100
    ctx.metric("without", "Rows without an outcome", without, unit="ratio", at_most=most)
    if without > most:
        raise BlockError(
            f"{without:.1%} of the rows from {tables.day_of(first)} to {tables.day_of(last)} have "
            f"no outcome, and the limit is {config.most_without:g}%. The outcomes are not complete "
            "yet.",
            measure="Rows without an outcome",
            share=without,
            limit=most,
            rows=int(inside.sum()),
        )
    _stop_if_a_day_is_missing(days[inside], has[inside], most)
    counts = pd.Series(days[inside & has]).value_counts().sort_index(ascending=False)
    enough = counts.cumsum() >= config.test_share / 100 * counts.sum()
    starts = int(enough.idxmax())
    until = starts - max(outcomes.known_after, 1)
    ctx.log(
        f"The test begins on {tables.day_of(starts)}. An outcome takes {outcomes.known_after} days "
        f"to be known, so the model learns from days until {tables.day_of(until)}"
    )
    if not (inside & (days <= until)).any():
        raise BlockError(
            f"There are no days to learn from: the test begins on {tables.day_of(starts)}, and "
            f"{outcomes.known_after} days before it the tables have nothing. Upload older days."
        )
    ids = pd.util.hash_array(rows.column(features.id).to_pandas().to_numpy(dtype=object))
    before, testing = (
        np.unique(ids[inside & (days <= until)]),
        np.unique(ids[inside & (days >= starts)]),
    )
    repeat = float(np.isin(testing, before).mean())
    if repeat > FEW_REPEAT:
        ctx.log(
            f"{repeat:.0%} of the customers of the test were there before, so "
            f"{config.test_customers:g}% of all customers are only for the test"
        )
    return Where(
        test_starts=starts,
        learn_until=until,
        first=int(first),
        last=int(last),
        customers_repeat=repeat > FEW_REPEAT,
        test=config.test_customers / 100,
        validation=config.validation_share / 100,
    )


def _stop_if_a_day_is_missing(days: np.ndarray, has: np.ndarray, most: float) -> None:
    """The newest month with half of its outcomes is little of three years, and all of the test."""
    import pandas as pd

    found = pd.DataFrame({"day": days, "without": ~has}).groupby("day")["without"]
    found = found.agg(["size", "mean"])
    found = found[found["size"] >= SOME_ROWS]
    limit = max(MOST_BAD_IN_A_DAY / 100, most)
    if not found.empty and found["mean"].max() > limit:
        raise BlockError(
            f"{found['mean'].max():.1%} of the rows of {tables.day_of(found['mean'].idxmax())} "
            f"have no outcome, and the limit for one day is {limit:.0%}. The outcomes of that day "
            "are not complete yet.",
            measure="Rows without an outcome",
            share=float(found["mean"].max()),
            limit=limit,
        )


def _same(rows, features, days, known, outcomes, later) -> np.ndarray:
    import numpy as np
    import pandas as pd

    def together(table, id, when):
        ids = table.column(id).to_pandas().to_numpy(dtype=object)
        return pd.util.hash_array(ids) ^ (when.astype("uint64") * np.uint64(0x9E3779B97F4A7C15))

    return np.isin(together(rows, features.id, days), together(known, outcomes.id, later))


def _with_outcome(features, outcomes, group: int, where: Where):
    """The rows of some customers with their outcome beside them; those without one are left."""
    import numpy as np
    import pandas as pd
    import pyarrow as pa

    table = features.read(features.names, group)
    tables.one_row_a_day(table, features.name, features.id, features.day)
    answer = outcomes.about["outcome"]
    known = outcomes.read([outcomes.id, outcomes.day, answer], group)
    days = tables.as_days(table.column(features.day))
    left = pd.DataFrame({"id": table.column(features.id).to_pandas(), "day": days})
    right = pd.DataFrame(
        {
            "id": known.column(outcomes.id).to_pandas(),
            "day": tables.as_days(known.column(outcomes.day)),
            "at": np.arange(known.num_rows),
        }
    )
    met = left.merge(right, on=["id", "day"], how="left", validate="many_to_one")
    if len(met) != len(left):
        raise BlockError("Joining the outcomes added rows, so nothing was written.")
    there = met["at"].notna().to_numpy()
    at = pa.array(met["at"].fillna(0).to_numpy().astype("int64"), mask=~there)
    table = table.append_column(answer, known.column(answer).take(at)).filter(_mask(there))
    left = left[there]
    early = left["id"][left["day"] <= where.learn_until].unique()
    was_before = left["id"].isin(early).to_numpy()
    customers = (
        tables.digits_of(table.column(features.id)) if table.num_rows else np.array([], "float64")
    )
    return table, days[there], customers, was_before


def _mask(rows: np.ndarray) -> Any:
    import pyarrow as pa

    return pa.array(rows)


# What each part has ---------------------------------------------------------------


class _Count:
    def __init__(self) -> None:
        self.rows, self.customers, self.total = 0, 0, 0.0
        self.first: int | None = None
        self.last: int | None = None
        self.values: set[float] = set()

    def add(self, table: pa.Table, days: np.ndarray, features, outcomes) -> None:
        import pyarrow as pa
        import pyarrow.compute as pc

        self.rows += table.num_rows
        # A customer is in only one group, so the groups can be added.
        self.customers += pc.count_distinct(table.column(features.id)).as_py()
        self.first = min(int(days.min()), self.first if self.first is not None else int(days.min()))
        self.last = max(int(days.max()), self.last if self.last is not None else int(days.max()))
        answers = table.column(outcomes.about["outcome"]).cast(pa.float64())
        self.total += pc.sum(answers).as_py() or 0.0
        if len(self.values) < 2:
            self.values |= set(pc.unique(answers).to_pylist()[:2])

    def out(self) -> dict[str, Any]:
        return {
            "rows": self.rows,
            "customers": self.customers,
            "days": [tables.day_of(self.first), tables.day_of(self.last)],
            "outcome": round(self.total / self.rows, 4),
        }


def _refuse_if_poor(counts: list[_Count]) -> None:
    for split, count in zip(SPLITS, counts, strict=True):
        if count.rows < LEAST_ROWS:
            raise BlockError(
                f"The part for {split} would have {count.rows} rows, and it needs at least "
                f"{LEAST_ROWS}. Upload more days, or change how the parts are separated."
            )
        if len(count.values) < 2:
            raise BlockError(
                f"In the part for {split} the outcome is always the same, so there is nothing to "
                "learn or to measure."
            )


def _say_unused(ctx, features, counts: list[_Count]) -> int:
    unused = features.about["rows"] - sum(count.rows for count in counts)
    if unused:
        ctx.log(
            f"{unused:,} rows are not used: they are in the gap before the test, their outcome is "
            "not known yet, or their customer is in another part"
        )
    return unused

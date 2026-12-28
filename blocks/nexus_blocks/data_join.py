"""Silver to gold: one table ready to use, only with what was known on each day."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from pydantic import BaseModel, ConfigDict, Field

from nexus_blocks import lake, tables
from nexus_blocks.registry import BlockError, Config, Port, block, setting

if TYPE_CHECKING:
    import pyarrow as pa


class Joined(BaseModel):
    """A table to add, and which of its columns; none said means all."""

    model_config = ConfigDict(extra="forbid")

    table: str
    columns: list[str] = []
    within: int | None = Field(default=None, ge=0, le=3650)  # days; older than this is missing


class JoinConfig(Config):
    name: str = setting("", "Table it makes")
    base: str = setting("", "Table with the customers and days")
    columns: list[str] = setting([], "Its columns; none means all")
    tables: list[Joined] = setting([], "Tables to add")
    least_found: float = setting(
        50, "Customers found in each table, at least", unit="%", ge=0, le=100
    )
    versions: dict[str, int] = setting({}, "Versions to read; Nexus says them in each run")


@block(
    "data.join",
    stage="data",
    label="Join",
    outputs={"table": Port()},
    config=JoinConfig,
    memory_mb=1024,
)
def join(ctx, config: JoinConfig) -> None:
    """Joins clean tables of silver into one in gold, ready for several models.

    For each customer and day of the first table it takes the newest row of the others that was
    already known on that day. It stops if joining adds a row, or if something comes from later.
    """
    project = ctx.pipeline["project"]
    base = _open(project, config.base, config.versions)
    others = [(_open(project, one.table, config.versions), one) for one in config.tables]
    sources = [source for table in (base, *(t for t, _ in others)) for source in table.sources()]
    key = tables.same_key(base, *(t for t, _ in others))
    if base.known_after:
        ctx.log(
            f"{base.name} is known {base.known_after} days after its day, so this table too. What "
            "the others give was already known on the day itself."
        )
    recipe = lake.recipe_of(
        block="data.join@1", sources=sources, config=config.model_dump(exclude={"versions"})
    )
    for source in sources:
        ctx.log(f"Reading {source['table']}, version {source['version']}")
    plan = _plan(base, others, config.columns)

    def write(draft: lake.Draft) -> lake.Version:
        return _write(ctx, draft, base, others, plan, config.least_found / 100)

    # A model that learned from a column only fits the one that still comes from the same place.
    whole = [(base, None), *((table, one.within) for table, one in others)]
    origins = {
        name: {"table": table.name, "column": column, "within": within}
        for (table, within), columns in zip(whole, plan, strict=True)
        for column, name in columns
    }

    made, is_new = lake.write_next(
        "gold",
        project,
        config.name,
        write,
        recipe=recipe,
        sources=sources,
        id=base.id,
        id_key=key,
        day=base.day,
        known_after=base.known_after,
        key=[base.id, base.day],
        origins=origins,
        adds=False,
        **tables.made_in(ctx),
    )
    number = made.number
    if is_new:
        ctx.log(f"Gold has version {number} of {config.name}: {made.manifest['rows']:,} rows")
    else:
        ctx.log(f"Nothing changed since version {number}, so there is no new one")
    ctx.metric("rows", "Rows", made.manifest["rows"], track=True)
    ctx.metric("columns", "Columns", len(made.manifest["columns"]))
    ctx.extra["found"] = made.manifest["found"]
    ctx.publish("table", made)


def _open(project: str, name: str, versions: dict[str, int]) -> tables.Table:
    if not name:
        raise BlockError("The table to begin with was not said.")
    table = tables.Table("silver", project, name, versions.get(name, 0))
    if not table.id or not table.day:
        raise BlockError(f"{name} has no customer or no day, so it cannot be joined.")
    if table.about.get("outcome"):
        raise BlockError(
            f"{name} says what happened later, so a model could see the future. It is only for "
            "training sets."
        )
    return table


Plan = list[tuple[str, str]]  # column of a table -> its name in gold


def _plan(base: tables.Table, others: list, columns: list[str]) -> list[Plan]:
    """The columns that each table gives. A name that is taken gets the name of its table."""
    own = {base.id, base.day}
    plans = [
        [(base.id, base.id), (base.day, base.day)]
        + [(c, c) for c in _chosen(base, columns) if c not in own]
    ]
    taken = {name.lower() for _, name in plans[0]}
    for table, one in others:
        plan: Plan = []
        for column in _chosen(table, one.columns):
            if column in (table.id, table.day):
                continue
            name = column
            if name.lower() in taken:
                name = f"{table.name.replace('-', '_')}_{column}"
            if name.lower() in taken:
                raise BlockError(f"Two columns would be called {name}.")
            taken.add(name.lower())
            plan.append((column, name))
        plans.append(plan)
    return plans


def _chosen(table: tables.Table, columns: list[str]) -> list[str]:
    absent = sorted(set(columns) - set(table.names))
    if absent:
        raise BlockError(f"{table.name} has no column called: {', '.join(absent)}.")
    return columns or table.names


def _write(
    ctx,
    draft: lake.Draft,
    base: tables.Table,
    others: list,
    plans: list[Plan],
    least: float,
) -> lake.Version:
    writer, found, total, days = tables.Writer(), [0] * len(others), 0, []
    with draft.add(lake.PART) as target, writer.to(target):
        for group in range(tables.GROUPS):
            left = base.read([c for c, _ in plans[0]], group)
            if not left.num_rows:
                continue
            tables.one_row_a_day(left, base.name, base.id, base.day)
            left = left.sort_by([(base.id, "ascending"), (base.day, "ascending")])
            rows = left.num_rows
            when = tables.as_days(left.column(base.day))
            days += [when.min(), when.max()]
            for n, (table, one) in enumerate(others):
                right, there = _newest_known(left, base, when, table, one, plans[n + 1])
                found[n] += there
                for name in right.schema.names:
                    left = left.append_column(name, right.column(name))
            if left.num_rows != rows:
                raise BlockError("Joining changed the number of rows, so nothing was written.")
            total += rows
            writer.add(left)
    if not total:
        raise BlockError(f"{base.name} has no rows.")
    shares = []
    for (table, _), count in zip(others, found, strict=True):
        share = count / total
        shares.append({"table": table.name, "share": round(share, 4)})
        name = f"found_{table.name.replace('-', '_')}"
        label = f"Rows found in {table.name}"
        ctx.metric(name, label, share, unit="ratio", at_least=least)
        ctx.log(f"{table.name}: known for {share:.1%} of the rows")
        if share < least:
            raise BlockError(
                f"{table.name} has something known for only {share:.1%} of the rows, and the "
                f"limit is {least:.0%}. See if its days or its customers are the right ones.",
                measure=label,
                share=share,
                limit=least,
                rows=total,
            )
    return draft.finish(
        rows=total,
        columns=writer.columns(),
        found=shares,
        days=[tables.day_of(min(days)), tables.day_of(max(days))],
    )


def _newest_known(
    left: pa.Table,
    base: tables.Table,
    when: Any,
    table: tables.Table,
    one: Joined,
    plan: Plan,
) -> tuple[pa.Table, int]:
    """For each row of ``left``, the newest row that was already known on its day, or nothing."""
    import numpy as np
    import pandas as pd
    import pyarrow as pa

    group = int(left.column(base.id)[0].as_py()[len(tables.CODE)], 16) * tables.GROUPS // 16
    right = table.read([*dict.fromkeys([table.id, table.day, *(c for c, _ in plan)])], group)
    tables.one_row_a_day(right, table.name, table.id, table.day)
    known = tables.as_days(right.column(table.day)) + table.known_after
    asked = pd.DataFrame(
        {"id": left.column(base.id).to_pandas(), "day": when, "row": np.arange(len(when))}
    ).sort_values("day", kind="stable")
    given = pd.DataFrame(
        {"id": right.column(table.id).to_pandas(), "known": known, "at": np.arange(len(known))}
    ).sort_values("known", kind="stable")
    met = pd.merge_asof(
        asked, given, left_on="day", right_on="known", by="id", tolerance=one.within
    ).sort_values("row", kind="stable")
    there = met["at"].notna().to_numpy()
    if len(met) != len(when):
        raise BlockError(f"Joining {table.name} added rows, so nothing was written.")
    if (met["known"].to_numpy()[there] > when[there]).any():
        raise BlockError(f"{table.name} gave something from a later day, so nothing was written.")
    at = pa.array(met["at"].fillna(0).to_numpy().astype("int64"), mask=~there)
    taken = right.select([c for c, _ in plan]).take(at)
    return taken.rename_columns([name for _, name in plan]), int(there.sum())

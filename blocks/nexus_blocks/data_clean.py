"""Bronze to silver: types, no repeated rows, and codes instead of the ids of customers."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import TYPE_CHECKING, Any

from nexus_blocks import cleaning, lake, reading, tables
from nexus_blocks.registry import BlockError, Config, Port, block, setting
from nexus_blocks.rules import MOST_BAD_IN_A_DAY, SOME_ROWS, Rules

if TYPE_CHECKING:
    import numpy as np
    import pandas as pd
    import pyarrow as pa

REPEATED = "the same row twice"
AMBIGUOUS = "another row says something else about the same thing"


class CleanConfig(Config):
    table: str = setting("", "Table", description="Nexus says which one in each run")
    number: int = setting(0, "Version", ge=0, description="Nexus says which one in each run")


@block(
    "data.clean",
    stage="data",
    label="Clean",
    outputs={"clean": Port()},
    config=CleanConfig,
    memory_mb=1024,
)
def clean(ctx, config: CleanConfig) -> None:
    """Takes a file from bronze as it arrived and leaves it clean in silver.

    Each column gets its type, and the ids of customers become codes. Rows that break a rule of
    the table go to quarantine, beside the file, with the reason. When there are too many, nothing
    is written in silver and the last good version stays.
    """
    if not config.table or not config.number:
        raise BlockError("There is no file to clean. Upload one in the Data tab of the project.")
    project, table, number = ctx.pipeline["project"], config.table, config.number
    arrived = lake.open_version("bronze", project, table, number)
    rules = Rules(**arrived.manifest["rules"])
    key = tables.id_key() if rules.id else b""
    recipe = lake.recipe_of(
        block="data.clean@1",
        source=arrived.fingerprint,
        rules=rules.model_dump(),
        arrived=arrived.manifest["arrived"],
        key=tables.name_of_key(key) if key else None,
    )
    ctx.log(f"Reading {arrived.manifest['filename']}, version {number} of {table}")
    silver = lake.version_folder("silver", project, table, number)
    there = lake.open_folder(silver)
    if there is None:
        there = _clean(ctx, arrived, rules, key, project, table, number, recipe)
    elif there.manifest["recipe"] != recipe:
        raise BlockError(
            "This version was already cleaned with another secret key or other rules, and versions "
            "never change. Upload the file again to make a new one."
        )
    else:
        ctx.log("This version was already clean, so nothing was written")
    _say(ctx, there.manifest["quarantine"], rules)
    ctx.metric("rows", "Good rows", there.manifest["rows"], track=True)
    ctx.publish("clean", there)
    ctx.log(f"Silver has version {number}: {there.manifest['rows']:,} rows")


def _clean(ctx, arrived, rules, key, project, table, number, recipe) -> lake.Version:
    path = arrived.file()
    first = date.fromisoformat(arrived.manifest["arrived"])
    try:
        found = _look(ctx, path, rules, first)
    except reading.Unreadable as wrong:
        raise BlockError(str(wrong)) from wrong
    quarantine = found.summary()
    about = {
        "recipe": recipe,
        "sources": [{"layer": "bronze", "table": table, "version": number, **arrived.as_source()}],
        **tables.made_in(ctx),
    }
    if found.is_bad.any():
        folder = lake.quarantine_folder(project, table, number)
        quarantine["address"] = folder
        lake.write_folder(
            folder,
            lambda draft: _write_bad(draft, path, rules, first, found),
            table=table,
            version=number,
            quarantine=quarantine,
            **about,
        )
    ctx.extra["quarantine"] = quarantine
    _stop_if_too_many(ctx, found, quarantine, rules)
    _compare_with_before(ctx, project, table, number, found)
    return lake.write_version(
        "silver",
        project,
        table,
        number,
        lambda draft: _write_good(draft, path, rules, first, found, key, project),
        quarantine=quarantine,
        id=rules.id,
        id_key=tables.name_of_key(key) if key else None,
        day=rules.day,
        known_after=rules.known_after,
        outcome=rules.outcome,
        key=rules.key,
        adds=rules.adds,
        days=found.days(),
        **about,
    )


# First, everything is looked at ----------------------------------------------------------


@dataclass
class Found:
    """What is in the whole file: a flag for each row, never the rows themselves."""

    is_bad: np.ndarray
    day: np.ndarray | None
    reasons: dict[str, int]
    # For each row that repeats another: why. Pieces do not see each other, so it is known here.
    repeated: np.ndarray
    ambiguous: np.ndarray
    left_out: list[str] = field(default_factory=list)

    @property
    def rows(self) -> int:
        return len(self.is_bad)

    def summary(self) -> dict[str, Any]:
        reasons = sorted(self.reasons.items(), key=lambda one: -one[1])
        bad = int(self.is_bad.sum())
        return {
            "rows": bad,
            "of": self.rows,
            "share": bad / self.rows if self.rows else 0.0,
            "reasons": [{"reason": reason, "rows": rows} for reason, rows in reasons],
        }

    def days(self) -> list[str] | None:
        good = None if self.day is None else self.day[~self.is_bad]
        if good is None or not len(good):
            return None
        return [tables.day_of(good.min()), tables.day_of(good.max())]


def _look(ctx, path: Path, rules: Rules, arrived: date) -> Found:
    import numpy as np
    import pandas as pd

    bad, days, keys, rows, reasons = [], [], [], [], {}
    names: list[str] = []
    for piece in reading.in_pieces(path):
        if not names:
            names = piece.schema.names
            _check_columns(names, rules)
        made = cleaning.clean(piece, rules, arrived)
        bad.append(made.bad)
        for reason, which in made.why.items():
            reasons[reason] = reasons.get(reason, 0) + int(which.sum())
        if rules.day:
            days.append(tables.as_days(made.good.column(rules.day)))
        frame = _as_text(made.good)
        rows.append(pd.util.hash_pandas_object(frame, index=False).to_numpy())
        keys.append(pd.util.hash_pandas_object(frame[rules.key], index=False).to_numpy())
    is_bad = np.concatenate(bad)
    if not len(is_bad):
        raise BlockError("The file has no rows.")
    repeated, ambiguous = _repeated(is_bad, np.concatenate(keys), np.concatenate(rows))
    for reason, which in ((REPEATED, repeated), (AMBIGUOUS, ambiguous)):
        if which.any():
            reasons[reason] = int(which.sum())
    known = {column.name for column in rules.columns}
    left_out = [name for name in names if name not in known]
    if left_out:
        ctx.log(f"Columns that the table does not have, left out: {', '.join(left_out)}", "WARN")
    personal = [column.name for column in rules.columns if column.kind == "personal"]
    if personal:
        ctx.log(f"Personal, so they stay in bronze: {', '.join(personal)}")
    ctx.log(f"{len(is_bad):,} rows, {len(rules.kept)} columns")
    return Found(
        is_bad=is_bad | repeated | ambiguous,
        day=np.concatenate(days) if days else None,
        reasons=reasons,
        repeated=repeated,
        ambiguous=ambiguous,
        left_out=left_out,
    )


def _as_text(rows: pa.Table) -> pd.DataFrame:
    """The same value is always the same text. As numbers, a column has another type in a piece
    of the file where one is missing, and two equal rows would look different."""
    import pyarrow as pa
    import pyarrow.compute as pc

    text = [pc.fill_null(column.cast(pa.string()), "\0") for column in rows.columns]
    return pa.table(text, names=rows.schema.names).to_pandas()


def _check_columns(names: list[str], rules: Rules) -> None:
    absent = [column.name for column in rules.columns if column.name not in names]
    if absent:
        raise BlockError(f"The file has no column called: {', '.join(absent)}.")


def _repeated(is_bad, keys, rows):
    """Rows about the same thing. If they are equal, the first stays; if not, none is trusted."""
    import numpy as np
    import pandas as pd

    good = np.flatnonzero(~is_bad)
    frame = pd.DataFrame({"key": keys[good], "row": rows[good]})
    repeated, ambiguous = np.zeros(len(is_bad), bool), np.zeros(len(is_bad), bool)
    again = frame["key"].duplicated(keep=False)
    if again.any():
        group = frame[again].groupby("key")["row"]
        differ = group.transform("nunique") > 1
        ambiguous[good[differ.index[differ]]] = True
        same = differ.index[~differ]
        repeated[good[same[frame.loc[same, "key"].duplicated()]]] = True
    return repeated, ambiguous


def _stop_if_too_many(ctx, found: Found, quarantine: dict[str, Any], rules: Rules) -> None:
    share, limit = quarantine["share"], rules.most_bad / 100
    ctx.metric("bad_rows", "Bad rows", share, unit="ratio", at_most=limit, track=True)
    parts = [{"label": r["reason"], "rows": r["rows"]} for r in quarantine["reasons"]]
    detail = {"measure": "Bad rows", "rows": found.rows, "parts": parts}
    if share > limit or share == 1:
        _say(ctx, quarantine, rules)
        raise BlockError(
            f"{quarantine['rows']:,} of {found.rows:,} rows ({share:.1%}) are not good, and the "
            f"limit is {rules.most_bad:g}%. The most common reason is {parts[0]['label']}. Silver "
            "stays as it was.",
            share=share,
            limit=limit,
            **detail,
        )
    day, worst = _worst_day(found)
    most = max(MOST_BAD_IN_A_DAY, rules.most_bad) / 100
    if worst > most:
        _say(ctx, quarantine, rules)
        raise BlockError(
            f"{worst:.1%} of the rows of {day} are not good, and the limit for one day is "
            f"{most:.0%}. The rest of the file is fine, so look at that day. Silver stays as it "
            "was.",
            share=worst,
            limit=most,
            **detail,
        )


def _worst_day(found: Found) -> tuple[str, float]:
    """One broken month hides in a file of two years, so each day is also looked at alone."""
    import pandas as pd

    if found.day is None:
        return "", 0.0
    days = pd.DataFrame({"day": found.day, "bad": found.is_bad}).groupby("day")["bad"]
    counts = days.agg(["size", "mean"])
    counts = counts[(counts["size"] >= SOME_ROWS) & (counts.index != 0)]
    if counts.empty:
        return "", 0.0
    return tables.day_of(counts["mean"].idxmax()), float(counts["mean"].max())


def _compare_with_before(ctx, project: str, table: str, number: int, found: Found) -> None:
    before = [v for v in lake.versions("silver", project, table) if v.number < number]
    good = int((~found.is_bad).sum())
    if before and good < before[-1].manifest["rows"] / 2 and not before[-1].manifest["adds"]:
        ctx.log(
            f"This file has {good:,} rows and the version before had "
            f"{before[-1].manifest['rows']:,}. If it brings only what is new, say so in the rules "
            "of the table.",
            "WARN",
        )


def _say(ctx, quarantine: dict[str, Any], rules: Rules) -> None:
    if not quarantine["rows"]:
        ctx.log("Every row is good")
    for one in quarantine["reasons"]:
        ctx.log(f"{one['rows']:,} rows in quarantine: {one['reason']}", "WARN")


# Then it is written ---------------------------------------------------------------


def _write_good(draft, path, rules, arrived, found, key, project) -> lake.Version:
    import pyarrow as pa

    writer, at = tables.Writer(), 0
    with draft.add(lake.PART) as target, writer.to(target):
        for piece in reading.in_pieces(path):
            is_good = ~found.is_bad[at : at + piece.num_rows]
            at += piece.num_rows
            made = cleaning.clean(piece, rules, arrived).good.filter(pa.array(is_good))
            if rules.id:
                where = made.schema.get_field_index(rules.id)
                coded = tables.codes(key, project, made.column(rules.id).combine_chunks())
                made = made.set_column(where, rules.id, coded)
            writer.add(made)
    return draft.finish(rows=writer.rows, columns=writer.columns())


def _write_bad(draft, path, rules: Rules, arrived: date, found: Found) -> lake.Version:
    """The rows as they arrived, with their place in the file and every reason."""
    import numpy as np
    import pyarrow as pa

    writer, at = tables.Writer(), 0
    with draft.add(lake.PART) as target, writer.to(target):
        for piece in reading.in_pieces(path):
            here = slice(at, at + piece.num_rows)
            which = np.flatnonzero(found.is_bad[here])
            why = cleaning.clean(piece, rules, arrived).why
            why |= {REPEATED: found.repeated[here], AMBIGUOUS: found.ambiguous[here]}
            reasons = ["; ".join(r for r, rows in why.items() if rows[n]) for n in which]
            at += piece.num_rows
            if len(which):
                rows = piece.take(pa.array(which))
                own = {"_row", "_reasons"}  # a file can have columns with these names too
                names = [f"{name}_" if name in own else name for name in rows.schema.names]
                rows = rows.rename_columns(names)
                rows = rows.add_column(0, "_reasons", pa.array(reasons, pa.string()))
                line = pa.array(which + here.start + 1, pa.int64())
                writer.add(rows.add_column(0, "_row", line))
    return draft.finish(rows=writer.rows, columns=writer.columns())

"""Turns the text of a file into the types of its table, and finds the rows that are not good.

It works on a piece of the file at a time and never says a value, only the column and the reason:
the reasons are read by people who may not see the records of customers.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import TYPE_CHECKING, Any

from nexus_blocks.rules import Column, Rules

if TYPE_CHECKING:
    import numpy as np
    import pyarrow as pa

EARLIEST = date(1900, 1, 1)
YES = {"1", "1.0", "yes", "y", "si", "sí", "s", "true", "t"}
NO = {"0", "0.0", "no", "n", "false", "f"}
DAMAGED = r"^\d+(\.\d+)?[eE]\+?\d+$"  # what a spreadsheet does to a long number


@dataclass
class Piece:
    """Some rows with their types. ``bad`` says which are not good, and ``why`` the reasons."""

    good: pa.Table
    bad: np.ndarray
    why: dict[str, np.ndarray] = field(default_factory=dict)


def clean(piece: pa.Table, rules: Rules, arrived: date) -> Piece:
    import numpy as np
    import pyarrow as pa

    why: dict[str, np.ndarray] = {}
    columns = {}
    for column in rules.kept:
        text = _trimmed(piece.column(column.name))
        values, wrong, reason = _typed(column, text)
        there = ~_nulls(text)
        _note(why, f"{column.name}: {reason}", there & wrong)
        if rules.is_needed(column):
            _note(why, f"{column.name}: empty", ~there)
        for limit, word in ((column.least, "below"), (column.most, "above")):
            if limit is not None:
                _note(why, f"{column.name}: {word} {limit:g}", _outside(values, limit, word))
        if column.name == rules.day:
            _note(why, f"{column.name}: a day that had not come yet", _after(values, arrived))
            if rules.outcome:
                # Whoever has not failed yet would look as someone who never will.
                known = arrived - timedelta(days=rules.known_after)
                soon = _after(values, known) & ~_after(values, arrived)
                reason = f"what happens in {rules.known_after} days was not known yet"
                _note(why, f"{column.name}: {reason}", soon)
        columns[column.name] = values
    bad = np.zeros(piece.num_rows, bool)
    for found in why.values():
        bad |= found
    return Piece(pa.table(columns), bad, why)


def _note(why: dict[str, np.ndarray], reason: str, rows: np.ndarray) -> None:
    if rows.any():
        why[reason] = rows


def _trimmed(column: pa.ChunkedArray) -> pa.Array:
    import pyarrow.compute as pc

    text = pc.utf8_trim_whitespace(column.combine_chunks())
    return pc.if_else(pc.equal(text, ""), None, text)


def _nulls(values: pa.Array) -> np.ndarray:
    import pyarrow.compute as pc

    return pc.is_null(values).to_numpy(zero_copy_only=False)


def _matches(text: pa.Array, pattern: str) -> pa.Array:
    import pyarrow.compute as pc

    return pc.fill_null(pc.match_substring_regex(text, pattern), False)


def _typed(column: Column, text: pa.Array) -> tuple[pa.Array, np.ndarray, str]:
    """The values with their type, the rows that could not have it, and why not."""
    import pyarrow as pa
    import pyarrow.compute as pc

    if column.kind == "id":
        damaged = _matches(text, DAMAGED)
        same = pc.replace_substring_regex(text, r"^(\d+)\.0+$", r"\1")  # 123.0 is the customer 123
        return same, damaged.to_numpy(zero_copy_only=False), "damaged by a spreadsheet"
    if column.kind == "text":
        return text, _nulls(text) & False, ""
    if column.kind == "whole":
        fits = _matches(text, r"^[+-]?\d{1,18}(\.0+)?$")
        plain = pc.replace_substring_regex(text, r"^\+|\.0+$", "")
        values = pc.if_else(fits, plain, None).cast(pa.int64())
        return values, _nulls(values), "not a whole number"
    if column.kind == "number":
        fits = _matches(text, r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$")
        plain = pc.replace_substring_regex(text, r"^\+", "")
        values = pc.if_else(fits, plain, None).cast(pa.float64())
        values = pc.if_else(pc.is_finite(values), values, None)  # 1e400 does not fit
        return values, _nulls(values), "not a number"
    if column.kind == "yes_no":
        values = _each(text, _yes_or_no, pa.bool_())
        return values, _nulls(values), "neither yes nor no"
    values = _each(text, _day_first if column.day_first else _year_first, pa.date32())
    shape = "31/12/2026" if column.day_first else "2026-12-31"
    return values, _nulls(values), f"not a day like {shape}"


def _each(text: pa.Array, read: Callable[[str], Any], kind: pa.DataType) -> pa.Array:
    """There are few different days, so each one is read once."""
    import pyarrow as pa

    found = text.dictionary_encode()
    known = [None if one is None else read(one) for one in found.dictionary.to_pylist()]
    return pa.array(known, kind).take(found.indices)


def _yes_or_no(text: str) -> bool | None:
    word = text.lower()
    return True if word in YES else False if word in NO else None


def _year_first(text: str) -> date | None:
    found = re.match(r"^(\d{4}-\d{2}-\d{2})([ T]\d.*)?$", text)
    return _day(found[1]) if found else None


def _day_first(text: str) -> date | None:
    found = re.match(r"^(\d{2})[/-](\d{2})[/-](\d{4})$", text)
    return _day(f"{found[3]}-{found[2]}-{found[1]}") if found else None


def _day(text: str) -> date | None:
    try:
        day = date.fromisoformat(text)
    except ValueError:
        return None
    return day if day >= EARLIEST else None


def _outside(values: pa.Array, limit: float, word: str) -> np.ndarray:
    import pyarrow.compute as pc

    found = pc.less(values, limit) if word == "below" else pc.greater(values, limit)
    return pc.fill_null(found, False).to_numpy(zero_copy_only=False)


def _after(values: pa.Array, day: date) -> np.ndarray:
    import pyarrow as pa
    import pyarrow.compute as pc

    found = pc.greater(values, pa.scalar(day, pa.date32()))
    return pc.fill_null(found, False).to_numpy(zero_copy_only=False)

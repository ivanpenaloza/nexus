"""Opens a file that someone uploaded, with every value as text.

Nothing is guessed: a number that lost its leading zeros, or a day with its month in the wrong
place, cannot be found again later. What a value means is decided by the rules of its table.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import pyarrow as pa

SUFFIXES = (".csv", ".parquet")
SEPARATORS = (",", ";", "\t", "|")
MISSING = ["", "NULL", "null", "NaN", "nan"]
BLOCK_BYTES = 2 * 1024 * 1024


class Unreadable(ValueError):
    """The file cannot be read as a table; the text says why and what to do."""


def in_pieces(path: Path, suffix: str | None = None) -> Iterator[pa.Table]:
    """The file piece by piece, so its size does not decide how much memory it needs."""
    import csv

    import pyarrow as pa

    suffix = (suffix or path.suffix).lower()
    if suffix not in SUFFIXES:
        raise Unreadable("Upload a .csv or .parquet file.")
    try:
        yield from _csv(path) if suffix == ".csv" else _parquet(path)
    except (pa.ArrowException, OSError, csv.Error) as wrong:
        raise Unreadable(_in_words(str(wrong))) from wrong


def _csv(path: Path) -> Iterator[pa.Table]:
    import pyarrow as pa
    from pyarrow import csv

    names, separator = _header(path)
    empty = pa.table([pa.array([], pa.string()) for _ in names], names=names)
    if _lines(path) < 2:
        yield empty
        return
    reader = csv.open_csv(
        path,
        read_options=csv.ReadOptions(block_size=BLOCK_BYTES),
        parse_options=csv.ParseOptions(delimiter=separator),
        convert_options=csv.ConvertOptions(
            column_types={name: pa.string() for name in names},
            null_values=MISSING,
            strings_can_be_null=True,
        ),
    )
    rows = 0
    for piece in reader:
        rows += piece.num_rows
        yield pa.Table.from_batches([piece])
    if len(names) > 1 and rows != _lines(path) - 1:
        # A quote that is never closed takes the lines after it into one value, without an error.
        raise Unreadable(
            f"The file has {_lines(path) - 1:,} lines with data but {rows:,} rows were read. "
            "Look for a text with a line break, or a quote that is not closed."
        )


def _lines(path: Path) -> int:
    with path.open("rb") as file:
        return sum(1 for line in file if line.strip(b"\r\n"))


def _header(path: Path) -> tuple[list[str], str]:
    """The names of the columns, and what separates them."""
    import csv

    with path.open("rb") as file:
        first = file.readline(1024 * 1024)
    if first.startswith((b"\xff\xfe", b"\xfe\xff")) or b"\x00" in first:
        raise Unreadable(NOT_UTF8)
    try:
        line = first.decode("utf-8-sig").rstrip("\r\n")
    except UnicodeDecodeError as wrong:
        raise Unreadable(NOT_UTF8) from wrong
    if not line.strip():
        raise Unreadable("The first line must have the names of the columns, and it is empty.")
    separator = max(SEPARATORS, key=line.count)
    names = next(csv.reader([line], delimiter=separator))
    _check_names(names)
    return names, separator


NOT_UTF8 = (
    "The file is not in UTF-8, so its accents would be damaged. In Excel, save it as "
    "“CSV UTF-8 (comma delimited)” and upload it again."
)


def _check_names(names: list[str]) -> None:
    if any(name != name.strip() for name in names):
        raise Unreadable("The name of a column begins or ends with a space.")
    if any(not name for name in names):
        raise Unreadable("A column has no name in the first line.")
    seen: set[str] = set()
    for name in names:
        if name.lower() in seen:
            raise Unreadable(f"Two columns are called {name}.")
        seen.add(name.lower())


def _parquet(path: Path) -> Iterator[pa.Table]:
    import pyarrow as pa
    from pyarrow import parquet

    file = parquet.ParquetFile(path)
    names = file.schema_arrow.names
    _check_names(names)
    for piece in file.iter_batches(64 * 1024):
        columns = [_as_text(name, piece.column(name)) for name in names]
        yield pa.table(columns, names=names)
    if file.metadata.num_rows == 0:
        yield pa.table([pa.array([], pa.string()) for _ in names], names=names)


def _as_text(name: str, values: pa.Array) -> pa.Array:
    import pyarrow as pa
    import pyarrow.compute as pc

    kind = values.type
    if pa.types.is_dictionary(kind):
        values = values.dictionary_decode()
        kind = values.type
    if pa.types.is_nested(kind) or pa.types.is_binary(kind) or pa.types.is_large_binary(kind):
        raise Unreadable(f"The column {name} has lists or files inside, not one value in each row.")
    if pa.types.is_floating(kind):
        # Tools write whole numbers with missing values as 123.0: the .0 was never there.
        # Large ones would be written as 1.2345678901e+10, and as whole numbers they are exact.
        numbers = values.cast(pa.float64())
        whole = pc.and_(pc.equal(pc.floor(numbers), numbers), pc.less(pc.abs(numbers), 2.0**53))
        whole = pc.fill_null(whole, False)
        exact = pc.if_else(whole, numbers, 0.0).cast(pa.int64()).cast(pa.string())
        text = pc.if_else(whole, exact, pc.cast(numbers, pa.string()))
        return pc.if_else(pc.fill_null(pc.is_nan(values), False), None, text)
    if pa.types.is_timestamp(kind) and kind.tz:
        raise Unreadable(f"The column {name} has a time zone. Save it as a plain day.")
    text = pc.cast(values, pa.string())
    return pc.if_else(pc.equal(text, ""), None, text)


def _in_words(said: str) -> str:
    if "UTF8" in said or "UTF-8" in said:
        return NOT_UTF8
    # The rest of what it says is the line itself, with everything of a customer.
    if found := re.search(r"Expected \d+ columns, got \d+", said):
        return f"Not every line has the same number of columns. {found[0]}."
    return "The file could not be read as a table."

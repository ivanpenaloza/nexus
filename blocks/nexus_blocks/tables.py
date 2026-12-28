"""What the blocks of the medallion share: tables read a few customers at a time, and codes."""

from __future__ import annotations

import hmac
import os
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import TYPE_CHECKING, Any, NamedTuple

from nexus_blocks import lake
from nexus_blocks.registry import BlockError

if TYPE_CHECKING:
    import pyarrow as pa

CODE = "c_"
CODE_LENGTH = 24  # hexadecimal digits: 96 bits, so two customers never get the same code
SHORTEST_KEY = 32
GROUPS = 16  # customers are taken in groups, so a large table needs the memory of a small one


# Codes instead of ids ---------------------------------------------------------------


def id_key() -> bytes:
    """The secret that makes the codes. It is never in the storage nor in git."""
    key = os.environ.get("NEXUS_ID_KEY", "")
    if len(key) < SHORTEST_KEY:
        raise BlockError(
            "The secret key that turns the ids of customers into codes is missing on this server. "
            "It is NEXUS_ID_KEY."
        )
    return key.encode()


def name_of_key(key: bytes) -> str:
    """Tells two keys apart without saying anything about them."""
    return hmac.digest(key, b"nexus: which key is this", "sha256").hex()[:12]


def code_of(key: bytes, project: str, customer: str) -> str:
    """The same customer has the same code in every table of a project, and another elsewhere."""
    made = hmac.digest(key, f"{project}\0{customer}".encode(), "sha256").hex()
    return CODE + made[:CODE_LENGTH]


def codes(key: bytes, project: str, ids: pa.Array) -> pa.Array:
    import pyarrow as pa

    found = ids.dictionary_encode()
    made = [None if i is None else code_of(key, project, i) for i in found.dictionary.to_pylist()]
    return pa.array(made, pa.string()).take(found.indices)


# Reading ---------------------------------------------------------------


class File(NamedTuple):
    """What is known of a file to say which ones make a table: never the file itself."""

    number: int
    fingerprint: str
    adds: bool
    is_clean: bool


def read_together(files: Iterable[File], number: int) -> list[int]:
    """The clean versions that make a table when it is read at ``number``, the newest file first.

    When each file has everything, only that one. When files only add, also the earlier ones, until
    one that had everything. A file that was cleaned again with new rules is read once, with the
    new ones, and stays in its place: it does not become newer than the files that came after it.
    """
    files = sorted(file for file in files if file.number <= number)
    if not next(file.adds for file in files if file.number == number):
        return [number]
    arrived: dict[str, int] = {}
    cleaned: dict[str, File] = {}
    for file in files:
        arrived.setdefault(file.fingerprint, file.number)
        if file.is_clean:
            cleaned[file.fingerprint] = file
    found = []
    for file in sorted(cleaned.values(), key=lambda f: -arrived[f.fingerprint]):
        found.append(file.number)
        if not file.adds:
            break
    return found


def same_key(*tables: Table) -> str | None:
    """The key that made the codes of all of them. With two, a customer would be two people."""
    keys = {version.manifest["id_key"] for table in tables for version in table.versions}
    if len(keys) > 1:
        raise BlockError(
            "These files were cleaned with different secret keys (NEXUS_ID_KEY), so the same "
            "customer has two codes. Put back the first key, and upload again the files that came "
            "after it changed."
        )
    return next(iter(keys))


class Table:
    """A version of a table in silver or gold, with the earlier ones when its files only add."""

    def __init__(self, layer: lake.Layer, project: str, name: str, number: int) -> None:
        if not number:
            raise BlockError(f"The version of {name} to read was not said.")
        self.name, self.number = name, number
        self.version = lake.open_version(layer, project, name, number)
        self.about = self.version.manifest
        self.versions = [self.version]
        if self.about.get("adds"):
            self.versions = self._with_the_earlier(project)
            for version in self.versions:
                self._check_that_it_fits(version)
        self.paths = [version.file() for version in self.versions]  # checks that they are whole

    def _with_the_earlier(self, project: str) -> list[lake.Version]:
        clean = {v.number: v for v in lake.versions("silver", project, self.name)}
        files = {
            v.number: File(v.number, v.fingerprint, v.manifest["rules"]["adds"], v.number in clean)
            for v in lake.versions("bronze", project, self.name)
        }
        return [clean[number] for number in read_together(files.values(), self.number)]

    def _check_that_it_fits(self, version: lake.Version) -> None:
        """Files are read together only when their rules say the same of each column."""
        types = {c["name"]: c["type"] for c in version.manifest["columns"]}
        changed = [
            column["name"]
            for column in self.about["columns"]
            if types.get(column["name"], column["type"]) != column["type"]
            and (types[column["name"]], column["type"]) != ("whole", "number")
        ]
        changed += [
            what for what in ("id", "day", "key") if version.manifest[what] != self.about[what]
        ]
        if changed:
            raise BlockError(
                f"The rules of {self.name} changed after version {version.number}, in: "
                f"{', '.join(changed)}. Its files are read together, so press Use the new rules on "
                "that version."
            )

    @property
    def id(self) -> str | None:
        return self.about.get("id")

    @property
    def day(self) -> str | None:
        return self.about.get("day")

    @property
    def known_after(self) -> int:
        return int(self.about.get("known_after") or 0)

    @property
    def names(self) -> list[str]:
        return [column["name"] for column in self.about["columns"]]

    def sources(self) -> list[dict[str, Any]]:
        return [
            {
                "layer": version.manifest["layer"],
                "table": self.name,
                "version": version.number,
                **version.as_source(),
            }
            for version in self.versions
        ]

    def read(self, columns: list[str], group: int | None = None) -> pa.Table:
        """Some columns, of all customers or of one group. The newest file wins."""
        import pyarrow as pa
        import pyarrow.compute as pc
        from pyarrow import dataset

        wanted = columns if len(self.paths) == 1 else [*dict.fromkeys([*columns, *self._key])]
        rows = _of_group(dataset.field(self.id), group) if group is not None else None
        found = []
        for path, version in zip(self.paths, self.versions, strict=True):
            there = {column["name"] for column in version.manifest["columns"]}
            piece = dataset.dataset(path).to_table(
                columns=[name for name in wanted if name in there],
                filter=rows,
                batch_readahead=2,
                fragment_readahead=1,
            )
            found.append(piece)
        if len(found) == 1:
            return found[0]
        table = pa.concat_tables(found, promote_options="permissive")
        for name in wanted:  # a column that is only in the newest rules
            if name not in table.schema.names:
                kind = next(c["type"] for c in self.about["columns"] if c["name"] == name)
                empty = pa.nulls(table.num_rows, _types()[kind])
                table = table.append_column(name, empty)
        repeated = table.select(self._key).to_pandas().duplicated().to_numpy()
        return table.filter(pc.invert(pa.array(repeated))).select(columns)

    @property
    def _key(self) -> list[str]:
        return self.about["key"]


def _of_group(field: Any, group: int):
    """The codes are spread evenly, so their first digit makes groups of the same size."""
    width = 16 // GROUPS
    first = f"{CODE}{group * width:x}"
    if group == GROUPS - 1:
        return field >= first
    return (field >= first) & (field < f"{CODE}{(group + 1) * width:x}")


def one_row_a_day(table: pa.Table, name: str, id: str, day: str) -> None:
    if table.select([id, day]).to_pandas().duplicated().any():
        raise BlockError(
            f"{name} has several rows for the same customer and day, so it cannot be known which "
            "one to use. Join only tables with one row for each customer and day."
        )


# Writing ---------------------------------------------------------------


class Writer:
    """Writes a table piece by piece, always in the same way, and counts what it has."""

    def __init__(self) -> None:
        self.rows = 0
        self._writer: Any = None
        self._missing: dict[str, int] = {}
        self._schema: pa.Schema | None = None

    @contextmanager
    def to(self, path: Path) -> Iterator[Writer]:
        from pyarrow import parquet

        self._open = lambda schema: parquet.ParquetWriter(path, schema)
        try:
            yield self
        finally:
            if self._writer:
                self._writer.close()

    def add(self, piece: pa.Table) -> None:
        if self._writer is None:
            self._schema = piece.schema.remove_metadata()
            self._writer = self._open(self._schema)
        self._writer.write_table(piece.cast(self._schema))
        self.rows += piece.num_rows
        for name in piece.schema.names:
            self._missing[name] = self._missing.get(name, 0) + piece.column(name).null_count

    def columns(self, *others: Writer) -> list[dict[str, Any]]:
        """What each column is, and the share of rows without it; also with other parts."""
        parts = (self, *others)
        rows = sum(part.rows for part in parts)
        return [
            {
                "name": field.name,
                "type": WORDS.get(str(field.type), str(field.type)),
                "missing": round(sum(p._missing.get(field.name, 0) for p in parts) / rows, 4)
                if rows
                else 0.0,
            }
            for field in self._schema or ()
        ]


def _types() -> dict[str, Any]:
    import pyarrow as pa

    return {
        "text": pa.string(),
        "whole": pa.int64(),
        "number": pa.float64(),
        "yes_no": pa.bool_(),
        "day": pa.date32(),
    }


WORDS = {
    "string": "text",
    "int64": "whole",
    "double": "number",
    "bool": "yes_no",
    "date32[day]": "day",
}


def made_with() -> dict[str, str]:
    """The libraries that wrote a file. With others, the same rows can have other bytes."""
    import pandas as pd
    import pyarrow as pa

    return {"pyarrow": pa.__version__, "pandas": pd.__version__}


def made_in(ctx: Any) -> dict[str, Any]:
    """The run that wrote a version, for its manifest."""
    run, step = ctx.spec["run"], ctx.spec["step"]
    return {
        "made_by": run.get("requested_by") or "Schedule",
        "made_in": {
            "pipeline": run["dag_id"],
            "run": run["run_id"],
            "block": step["id"],
            "folder": lake.run_folder(run["dag_id"], run["run_id"]),
        },
        "made_with": made_with(),
    }


def as_days(column: pa.ChunkedArray):
    """Days as whole numbers, so that adding and comparing them never depends on their unit."""
    import pyarrow as pa

    return column.cast(pa.int32()).fill_null(0).to_numpy()


def day_of(number: int) -> str:
    from datetime import date, timedelta

    return (date(1970, 1, 1) + timedelta(days=int(number))).isoformat()


def digits_of(ids: pa.ChunkedArray):
    """A number from 0 to 1 for each customer, always the same one, spread evenly."""
    import numpy as np
    import pyarrow.compute as pc

    found = ids.combine_chunks().dictionary_encode()
    ends = pc.utf8_slice_codeunits(found.dictionary, len(CODE) + CODE_LENGTH - 8)
    share = np.array([int(end, 16) / 16**8 for end in ends.to_pylist()], dtype="float64")
    return share[found.indices.to_numpy()]

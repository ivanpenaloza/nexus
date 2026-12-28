"""Keeps a file that someone uploaded, as it arrived. Everything else is made from it."""

from __future__ import annotations

import shutil
from datetime import date
from pathlib import Path
from typing import TYPE_CHECKING, Any, BinaryIO

from nexus_blocks import lake, reading
from nexus_blocks.rules import Rules, first_idea

if TYPE_CHECKING:
    import pyarrow as pa

LOOKED_AT = 20_000  # rows of a file that are enough for a first idea of its rules


def look(path: Path) -> dict[str, Any]:
    """The columns of a file, and rules to begin with. Nothing is kept."""
    rows = _some_rows(path)
    if not rows.num_rows:
        raise reading.Unreadable("The file has no rows.")
    return first_idea(rows)


def _some_rows(path: Path) -> pa.Table:
    import pyarrow as pa

    pieces, total = [], 0
    for piece in reading.in_pieces(path):
        pieces.append(piece)
        total += piece.num_rows
        if total >= LOOKED_AT:
            break
    return pa.concat_tables(pieces)


def keep(
    content: BinaryIO, *, project: str, table: str, number: int, filename: str, rules: Rules,
    arrived: date, by: str,
) -> lake.Version:  # fmt: skip
    """Writes a file in bronze after reading it whole: one that does not open is refused."""
    content.seek(0)
    fingerprint = sha256_of(content)

    def write(draft: lake.Draft) -> lake.Version:
        content.seek(0)
        with draft.add(lake.file_name(filename)) as path:
            with path.open("wb") as target:
                shutil.copyfileobj(content, target)
            rows, columns = _count(path)
        return draft.finish(rows=rows, columns=columns)

    return lake.write_version(
        "bronze",
        project,
        table,
        number,
        write,
        recipe=lake.recipe_of(
            file=fingerprint, rules=rules.model_dump(), number=number, arrived=arrived
        ),
        filename=filename,
        arrived=arrived.isoformat(),
        rules=rules.model_dump(),
        sources=[],
        made_by=by,
    )


def _count(path: Path) -> tuple[int, list[dict[str, Any]]]:
    rows, missing = 0, {}
    for piece in reading.in_pieces(path, _suffix(path)):
        rows += piece.num_rows
        for name in piece.schema.names:
            missing[name] = missing.get(name, 0) + piece.column(name).null_count
    if not rows:
        raise reading.Unreadable("The file has no rows.")
    return rows, [
        {"name": name, "type": "text", "missing": round(count / rows, 4)}
        for name, count in missing.items()
    ]


def _suffix(draft: Path) -> str:
    """A file that is being written has another name until it is whole: .accounts.csv.<id>.part"""
    return Path(draft.name.rsplit(".", 2)[0]).suffix


def sha256_of(content: BinaryIO) -> str:
    import hashlib

    content.seek(0)
    return hashlib.file_digest(content, "sha256").hexdigest()

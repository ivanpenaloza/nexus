"""The storage, and small files in it. Everything is a key inside its folder: ``lake`` builds them.

A run keeps this in its folder:

<block>/try-1/records.parquet   what a try wrote
<block>/try-1/log.jsonl         one line of the log per line
<block>/try-1/result.json       how the try ended, whatever happened
<block>/result.json             the last try that worked
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any
from uuid import uuid4


def root() -> Path:
    kind, _, place = os.environ.get("NEXUS_STORAGE_URL", "file:./data").partition(":")
    if kind != "file" or not place:
        raise ValueError("NEXUS_STORAGE_URL must look like file:///data")
    return Path(place.removeprefix("//"))


def write_json(key: str, content: Any) -> None:
    """All or nothing: nobody ever reads half a file."""
    path = root() / key
    path.parent.mkdir(parents=True, exist_ok=True)
    # A name of its own: a try that Airflow lost can be writing the same file right now.
    draft = path.with_name(f".{path.name}.{uuid4().hex}.part")
    try:
        draft.write_text(json.dumps(content, ensure_ascii=False, default=str))
        on_disk(draft)
        draft.replace(path)
    finally:
        draft.unlink(missing_ok=True)


def read_json(key: str) -> Any | None:
    path = root() / key
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        pass
    # It may be there: it is new for this machine, or a link of ``lake`` became a file just now.
    try:
        ask_again(path.parent)
        return json.loads(path.read_text())
    except FileNotFoundError:
        return None


def ask_again(folder: Path) -> None:
    """A computer remembers for up to a minute what a folder of the network had, and what it did
    not have. Opening the folder makes it ask again."""
    os.scandir(folder).close()


def on_disk(path: Path) -> None:
    """Waits until a file is written for good. Without it, a computer that loses its power can
    keep the name of a file and not what it has."""
    with path.open("rb") as file:
        os.fsync(file.fileno())

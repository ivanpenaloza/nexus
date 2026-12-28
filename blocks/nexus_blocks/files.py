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


def root() -> Path:
    kind, _, place = os.environ.get("NEXUS_STORAGE_URL", "file:./data").partition(":")
    if kind != "file" or not place:
        raise ValueError("NEXUS_STORAGE_URL must look like file:///data")
    return Path(place.removeprefix("//"))


def write_json(key: str, content: Any) -> None:
    """All or nothing: nobody ever reads half a file."""
    path = root() / key
    path.parent.mkdir(parents=True, exist_ok=True)
    draft = path.with_name(path.name + ".part")
    draft.write_text(json.dumps(content, ensure_ascii=False, default=str))
    draft.replace(path)


def read_json(key: str) -> Any | None:
    try:
        return json.loads((root() / key).read_text())
    except FileNotFoundError:
        return None

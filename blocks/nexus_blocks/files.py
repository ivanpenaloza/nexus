"""Where a run keeps its files. Everything is a key inside the storage folder.

runs/<dag>/<run>/<block>/try-1/records.parquet   what a try wrote
runs/<dag>/<run>/<block>/try-1/log.jsonl         one line of the log per line
runs/<dag>/<run>/<block>/try-1/result.json       how the try ended, whatever happened
runs/<dag>/<run>/<block>/result.json             the last try that worked
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any


def root() -> Path:
    kind, _, place = os.environ.get("NEXUS_STORAGE_URL", "file:./data").partition(":")
    if kind != "file" or not place:
        raise ValueError("NEXUS_STORAGE_URL must look like file:///data")
    return Path(place.removeprefix("//"))


def run_key(dag_id: str, run_id: str) -> str:
    """The folder of a run. Airflow's run ids have characters that folders should not."""
    return f"runs/{dag_id}/{re.sub(r'[^A-Za-z0-9_-]', '-', run_id)}"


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

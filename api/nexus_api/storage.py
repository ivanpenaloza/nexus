"""Where uploaded files are kept, and how they are read back as tables."""

import uuid
from pathlib import Path

import pandas as pd

from nexus_api.config import get_settings

READERS = {
    ".csv": pd.read_csv,
    ".parquet": pd.read_parquet,
}
MAX_EXAMPLES = 3


def folder() -> Path:
    kind, _, place = get_settings().storage_url.partition(":")
    if kind != "file" or not place:
        raise ValueError("NEXUS_STORAGE_URL must look like file:///data")
    path = Path(place.removeprefix("//"))
    path.mkdir(parents=True, exist_ok=True)
    return path


def save(project_key: str, filename: str, content: bytes) -> str:
    """Store a file under a name of our own, so two uploads never collide."""
    suffix = Path(filename).suffix.lower()
    if suffix not in READERS:
        raise ValueError("Upload a .csv or .parquet file.")
    stored_as = f"{project_key}/{uuid.uuid4().hex}{suffix}"
    target = folder() / stored_as
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    return stored_as


def read(stored_as: str) -> pd.DataFrame:
    path = folder() / stored_as
    return READERS[path.suffix](path)


def remove(stored_as: str) -> None:
    (folder() / stored_as).unlink(missing_ok=True)


def describe(frame: pd.DataFrame) -> list[dict]:
    """Name, kind and a few example values of each column, to help map roles."""
    columns = []
    for name in frame.columns:
        series = frame[name]
        if pd.api.types.is_bool_dtype(series) or pd.api.types.is_numeric_dtype(series):
            kind = "number"
        elif pd.api.types.is_string_dtype(series) or series.dtype == object:
            kind = "text"
        else:
            kind = "other"
        examples = [str(v) for v in series.dropna().unique()[:MAX_EXAMPLES]]
        columns.append(
            {
                "name": str(name),
                "kind": kind,
                "distinct": int(series.nunique()),
                "examples": examples,
            }
        )
    return columns

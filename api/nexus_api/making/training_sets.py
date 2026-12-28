"""The records that a model learns from, as its code gets them.

The code never gets the ids of the customers, nor the test before the model is made, nor the
answers of the test ever.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from nexus_blocks import lake
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexus_api.models import Dataset, DatasetVersion, Model
from nexus_api.pipelines import datasets

OUTCOME = "outcome"
NUMBERS = ("whole", "number", "yes_no")


class NotUsable(ValueError):
    """The training set cannot be used; the text says why."""


def table_of(db: Session, model: Model) -> Dataset | None:
    return db.scalar(
        select(Dataset).where(
            Dataset.project_id == model.project_id,
            Dataset.kind == "training",
            Dataset.folder == model.key,
        )
    )


def version_of(db: Session, model: Model, number: int | None) -> DatasetVersion | None:
    """The one with that number, or the one to use now."""
    table = table_of(db, model)
    if table is None:
        return None
    if number is None:
        return datasets.current(table)
    return next((version for version in table.versions if version.number == number), None)


def opened(version: DatasetVersion) -> lake.Version:
    found = lake.open_folder(version.address)
    if found is None:
        raise NotUsable("The files of the training set are no longer there.")
    return found


def names(made: lake.Version) -> tuple[str, str, str]:
    """The columns that say who, when and what happened."""
    return made.manifest["id"], made.manifest["day"], made.manifest["outcome"]


def features(made: lake.Version, *, only_numbers: bool = False) -> list[str]:
    known = names(made)
    return [
        column["name"]
        for column in made.manifest["columns"]
        if column["name"] not in known and (not only_numbers or column["type"] in NUMBERS)
    ]


def used(db: Session, version: DatasetVersion) -> dict[str, Any]:
    """What a person needs to know of it. See TrainingSetUsed in the portal."""
    parts = version.detail["parts"]
    source = next(s for s in version.sources if s["layer"] == "gold")
    gold = db.scalar(
        select(Dataset).where(
            Dataset.project_id == version.dataset.project_id, Dataset.key == source["table"]
        )
    )
    return {
        "table": version.dataset.key,
        "number": version.number,
        "rows": {split: parts[split]["rows"] for split in lake.SPLITS},
        "days": {split: parts[split]["days"] for split in lake.SPLITS},
        "features": {
            "key": source["table"],
            "name": gold.name if gold else source["table"],
            "number": source["version"],
        },
    }


def write(source: Path, target: Path, made: lake.Version, *, with_answers: bool) -> None:
    """A copy without ids. The answers, when they go, are always called ``outcome``."""
    import pyarrow as pa
    from pyarrow import parquet

    id, _, answer = names(made)
    with parquet.ParquetFile(source) as file:
        wanted = [name for name in file.schema_arrow.names if name not in (id, answer)]
        if OUTCOME in wanted:
            raise NotUsable("A feature is called outcome, as the answer. Give it another name.")
        writer = None
        for batch in file.iter_batches(batch_size=50_000):
            table = pa.Table.from_batches([batch])
            piece = table.select(wanted)
            if with_answers and answer in table.schema.names:
                piece = piece.append_column(OUTCOME, table.column(answer).cast(pa.int8()))
            writer = writer or parquet.ParquetWriter(target, piece.schema)
            writer.write_table(piece)
        if writer is None:
            raise NotUsable("The training set has no rows.")
        writer.close()

from __future__ import annotations

from nexus_blocks import files
from nexus_blocks.registry import BlockError, Config, Port, block, setting


class FileConfig(Config):
    file: str = setting("", "File")
    name: str = setting("", "Name of the file")
    needs: list[str] = setting([], "Columns it must have")


@block(
    "extract.file",
    stage="extract",
    label="Extract",
    outputs={"known": Port()},
    config=FileConfig,
)
def read_file(ctx, config: FileConfig) -> None:
    """Reads a file of scored records that someone uploaded to the project."""
    import pandas as pd

    path = (files.root() / config.file).resolve()
    if not path.is_relative_to(files.root().resolve()) or not path.is_file():
        raise BlockError(f"The file '{config.name}' is no longer there.")
    ctx.log(f"Reading {config.name}")
    frame = pd.read_csv(path) if path.suffix == ".csv" else pd.read_parquet(path)
    absent = sorted(set(config.needs) - set(frame.columns))
    if absent:
        raise BlockError(f"The file has no column called: {', '.join(absent)}.")
    ctx.log(f"{len(frame):,} rows, {len(frame.columns)} columns")
    ctx.metric("rows", "Rows", len(frame))
    ctx.write("known", frame)

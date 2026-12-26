from __future__ import annotations

from nexus_blocks.registry import BlockError, Config, Port, block, setting


class FeaturesConfig(Config):
    fill: bool = setting(True, "Fill the numbers that are missing", per_run=True)


@block(
    "features.standard",
    stage="features",
    label="Features",
    inputs={"records": Port(), "known": Port(optional=True)},
    outputs={"features": Port(), "known_features": Port()},
    config=FeaturesConfig,
)
def standard(ctx, config: FeaturesConfig) -> None:
    """Checks the columns that the model reads, and fills missing numbers with the usual value.

    The usual value is the median of the same records.
    """
    from nexus_seed.customers import FEATURES

    records = ctx.read("records")
    tables = {"features": records}
    if ctx.has("known"):
        tables["known_features"] = ctx.read("known")
    for name, frame in tables.items():
        absent = sorted(set(FEATURES) - set(frame.columns))
        if absent:
            raise BlockError(f"These columns are missing: {', '.join(absent)}.")
        gaps = int(frame[FEATURES].isna().sum().sum())
        if gaps and config.fill:
            frame[FEATURES] = frame[FEATURES].fillna(records[FEATURES].median())
            ctx.log(f"{gaps} missing numbers filled with the usual value of their column")
        ctx.write(name, frame)
    ctx.metric("columns", "Columns the model reads", len(FEATURES))
    ctx.log(f"{len(FEATURES)} columns ready: {', '.join(FEATURES)}")

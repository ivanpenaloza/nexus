from __future__ import annotations

from nexus_blocks._mlflow import load_booster
from nexus_blocks.registry import BlockError, Config, Port, block, setting


class ScoreConfig(Config):
    version: int | None = setting(None, "Version of the model")
    rows: int = setting(1000, "Rows at a time", unit="rows", per_run=True, ge=100, le=100_000)


@block(
    "score.batch",
    stage="score",
    label="Score",
    inputs={
        "records": Port(optional=True),
        "known": Port(optional=True),
        "model": Port("model", optional=True),
    },
    outputs={"scored": Port(), "known_scored": Port()},
    config=ScoreConfig,
)
def batch(ctx, config: ScoreConfig) -> None:
    """Gives every customer the probability that one version of the model calculates."""
    import pandas as pd
    import xgboost as xgb
    from nexus_seed.customers import FEATURES

    if ctx.has("model"):
        made = ctx.output_of("model")
        version, run_id = made["version"], made["run_id"]
    else:
        version = config.version
        run_id = (ctx.models.get(str(version)) or {}).get("run_id")
    if not run_id:
        raise BlockError(f"Version {version} has no model file in MLflow.")
    booster = load_booster(run_id)
    ctx.log(f"Using version {version}, {booster.num_boosted_rounds()} trees")

    def score(frame: pd.DataFrame) -> pd.DataFrame:
        parts = [
            booster.predict(xgb.DMatrix(frame[FEATURES].iloc[at : at + config.rows]))
            for at in range(0, len(frame), config.rows)
        ]
        values = pd.concat([pd.Series(part) for part in parts], ignore_index=True)
        return frame.reset_index(drop=True).assign(score=values.astype(float).round(6))

    for port, output in (("records", "scored"), ("known", "known_scored")):
        if not ctx.has(port):
            continue
        frame = score(ctx.read(port))
        ctx.write(output, frame)
        ctx.log(f"{len(frame):,} customers scored, {frame['score'].mean():.1%} on average")
        if output == "scored" or not ctx.has("records"):
            ctx.metric("average_score", "Average score", float(frame["score"].mean()), unit="ratio")
    ctx.metric("version", "Version used", version)

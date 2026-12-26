"""The little that blocks ask of MLflow."""

from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from nexus_blocks import files
from nexus_blocks.registry import BlockError, OutsideError


def client():
    from mlflow import MlflowClient

    return MlflowClient()


def outside(action):
    """MLflow not answering is worth another try; anything it refuses is not."""
    from mlflow.exceptions import MlflowException

    try:
        return action()
    except MlflowException as problem:
        reason = str(problem).splitlines()[0][:200]
        if problem.get_http_status_code() in (400, 403, 404):
            raise BlockError(f"MLflow refused: {reason}") from problem
        raise OutsideError(f"MLflow did not answer: {reason}") from problem


def load_booster(run_id: str):
    """The model that a training run left. Its file never changes, so one copy is kept."""
    import xgboost as xgb

    kept = files.root() / "models" / run_id
    if not kept.exists():
        kept.parent.mkdir(parents=True, exist_ok=True)
        # A folder of its own: another block may be bringing the same model right now.
        draft = Path(tempfile.mkdtemp(prefix=f"{run_id}.", suffix=".part", dir=kept.parent))
        try:
            draft.chmod(0o755)
            outside(lambda: client().download_artifacts(run_id, "model", str(draft)))
            draft.rename(kept)
        except OSError:
            if not kept.exists():  # if it does, the other one was first
                raise
        finally:
            shutil.rmtree(draft, ignore_errors=True)
    found = [p for p in (kept / "model").glob("model.*") if p.suffix in (".ubj", ".json", ".xgb")]
    if not found:
        raise BlockError("The training run has no model file that this block can read.")
    booster = xgb.Booster()
    booster.load_model(found[0])
    return booster

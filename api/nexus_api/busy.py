"""What is running now, in words. The server asks before it turns itself off.

``python -m nexus_api.busy`` writes one line for each kind of work, and nothing when all is quiet.
A training or a pipeline of several days keeps the server on until it ends.
"""

from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nexus_api.clock import now
from nexus_api.db import new_session
from nexus_api.making import scoring, trainings
from nexus_api.models import Evaluation, PastJob, PipelineRun, Scoring, Training
from nexus_api.pipelines import sync

# An evaluation runs inside the API, and nobody corrects its state if the API ends in the middle.
# Much longer than any of them takes, so that a lost one does not keep the server on for ever.
LONGEST_EVALUATION = timedelta(hours=3)


def running(db: Session) -> dict[str, int]:
    """How many of each kind have not ended. Kinds without any are left out."""
    recent = now() - LONGEST_EVALUATION
    paused = select(PastJob.id).where(PastJob.state != "running")
    # The state of a version that is being made is inside a JSON column.
    making = [
        one
        for one in db.scalars(select(Training.making).where(Training.making.is_not(None)))
        if (one or {}).get("state") == "running"
    ]
    found = {
        "training": _count(db, Training, Training.state.in_(trainings.MOVING)),
        "version being made": len(making),
        "scoring": _count(db, Scoring, Scoring.state.in_(scoring.MOVING)),
        "pipeline run": _count(
            db,
            PipelineRun,
            PipelineRun.state.in_(sync.MOVING),
            # What waits in a group that someone paused begins only when they say so.
            (PipelineRun.state != "requested")
            | PipelineRun.past_job_id.is_(None)
            | PipelineRun.past_job_id.not_in(paused),
        ),
        "group of past days": _count(db, PastJob, PastJob.state == "running"),
        "evaluation": _count(
            db,
            Evaluation,
            Evaluation.status.in_(("queued", "running")),
            Evaluation.created_at > recent,
        ),
    }
    return {kind: many for kind, many in found.items() if many}


def _count(db: Session, table: type, *which) -> int:
    return db.scalar(select(func.count()).select_from(table).where(*which)) or 0


def main() -> None:
    with new_session() as db:
        for kind, many in running(db).items():
            print(f"{many} x {kind}")


if __name__ == "__main__":
    main()

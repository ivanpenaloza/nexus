"""The parts of the engine and when each last answered."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from nexus_api.clock import aware, now
from nexus_api.models import EnginePart
from nexus_api.pipelines.engine import get_engine

MOST_CHANGES = 50
QUIET_SECONDS = 60  # with no news for this long, the loop itself has stopped


def heard(
    db: Session, name: str, is_ok: bool, at: datetime | None = None, **detail: Any
) -> EnginePart:
    """Writes down whether a part answered. ``at``: when it last did, if it says so itself."""
    part = db.get(EnginePart, name)
    if part is None:
        part = EnginePart(name=name, state="", history=[], detail={})
        db.add(part)
    state = "ok" if is_ok else "down"
    if part.state != state:
        change = {"state": state, "from": now().isoformat()}
        part.state, part.history = state, [*part.history, change][-MOST_CHANGES:]
    if at or is_ok:
        part.last_at = at or now()
    if detail:
        part.detail = {**part.detail, **detail}
    return part


def brief(db: Session) -> dict[str, Any]:
    """The state of the engine in a sentence."""
    engine = get_engine()
    if engine is None:
        message = "This installation has no engine, so pipelines do not run."
        return {"state": "off", "since": None, "message": message}
    name = engine.name
    api, scheduler, reader = (db.get(EnginePart, n) for n in ("api", "scheduler", "reader"))
    if api is None:
        message = f"Nexus is connecting to {name} for the first time."
        return {"state": "down", "since": None, "message": message}
    if api.state != "ok":
        return {
            "state": "down",
            "since": api.history[-1]["from"],
            "message": f"{name} is not answering. You see what Nexus knew until then.",
        }
    checked = api.detail.get("checked_at")
    if checked and (now() - datetime.fromisoformat(checked)).total_seconds() > QUIET_SECONDS:
        return {
            "state": "down",
            "since": checked,
            "message": f"Nexus has stopped asking {name}. You see what it knew until then.",
        }
    for part, message in (
        (scheduler, f"{name}'s scheduler has stopped, so no block starts."),
        (reader, f"{name}'s file reader has stopped, so new pipelines and changes have to wait."),
    ):
        if part and part.state != "ok":
            return {"state": "degraded", "since": part.history[-1]["from"], "message": message}
    return {"state": "ok", "since": None, "message": f"{name} is healthy."}


def is_up(db: Session) -> bool:
    return brief(db)["state"] in ("ok", "degraded")


def steady_for(part: EnginePart | None) -> float:
    """For how many seconds a part has been well."""
    if part is None or part.state != "ok" or not part.history:
        return 0
    since = aware(datetime.fromisoformat(part.history[-1]["from"]))
    return (now() - since).total_seconds()

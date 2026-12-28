"""What the gate of VS Code asks, where each person has their own: who comes, and where they go.

The browser is at the address of VS Code, which is not the one of Nexus, and shows no key of Nexus
there. It comes in once with a ticket that lasts a minute, and gets a cookie that opens only the
VS Code of that person, and only while their session of Nexus lasts.
"""

from __future__ import annotations

import re
from typing import Annotated

from fastapi import APIRouter, Cookie, Form, Header, Query, Response
from fastapi.responses import PlainTextResponse, RedirectResponse

from nexus_api.clock import aware, now
from nexus_api.config import get_settings
from nexus_api.deps import Db, fail
from nexus_api.making import editors
from nexus_api.models import AccountSession

router = APIRouter(prefix="/gate", tags=["VS Code"])

PASS = "__Host-nexus-editor"
# The page of Nexus is in another address, so browsers ask for "None", and keep it apart from the
# one of any other page with "Partitioned".
HOW = "Path=/; Secure; HttpOnly; SameSite=None; Partitioned"
FOLDER = re.compile(r"/\?folder=[A-Za-z0-9%._-]+")


@router.post("/enter")
def enter(
    ticket: Annotated[str, Form(max_length=500)],
    to: Annotated[str, Query(max_length=1000)],
    origin: Annotated[str, Header()] = "",
) -> Response:
    """The form that the page of Nexus sends, and no other page."""
    gate = editors.get_gate()
    given = gate.enter(ticket) if gate and origin == get_settings().portal_url else None
    if given is None or not FOLDER.fullmatch(to):
        return PlainTextResponse("This entrance ended. Open the model again in Nexus.", 403)
    answer = RedirectResponse(to, status_code=303)
    answer.headers["Set-Cookie"] = f"{PASS}={given}; {HOW}"
    return answer


@router.get("/way", status_code=204)
def way(db: Db, given: Annotated[str, Cookie(alias=PASS)] = "") -> Response:
    """The gate asks it before each request, and takes the headers of the answer."""
    gate = editors.get_gate()
    digest = gate.session_of(given) if gate else None
    session = db.get(AccountSession, digest) if digest else None
    if session is None or aware(session.expires_at) <= now():
        raise fail(401, "no-session", "Your session in Nexus ended.")
    person = session.account_id
    db.rollback()  # nothing is held while Kubernetes is asked
    found = gate.way(person)
    if found is None:
        raise fail(403, "no-editor", "This VS Code is not on now.")
    return Response(
        status_code=204, headers={"X-Nexus-Way": found.address, "X-Nexus-Cookie": found.cookie}
    )

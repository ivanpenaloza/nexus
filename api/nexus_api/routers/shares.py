"""Sharing one thing of a project with other people, only to read. Only its owners can."""

import logging
import secrets

from fastapi import APIRouter, Response, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from nexus_api import audit, emails, sharing
from nexus_api.clock import now
from nexus_api.config import get_settings
from nexus_api.deps import Caller, Db, Owned, fail
from nexus_api.mail import Letter, Mail, MailProblem
from nexus_api.models import Account, Model, Project, SavedComparison, Share, SharePerson
from nexus_api.routers.comparisons import _find as find_comparison
from nexus_api.routers.evaluations import find_evaluation
from nexus_api.routers.registry import find_model
from nexus_api.routers.tools import find_tool
from nexus_api.schemas import (
    ReceivedShare,
    ShareIn,
    ShareOut,
    SharePatch,
    SharePersonIn,
    SharesOut,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/projects/{project_key}/shares", tags=["sharing"])
received = APIRouter(prefix="/shares", tags=["sharing"])

MOST_PEOPLE = 50
IN_WORDS = {
    "project": "the project",
    "model": "the model",
    "evaluation": "the report",
    "comparison": "the comparison",
    "map": "the map",
}


def _new_key() -> str:
    return secrets.token_urlsafe(24)


def thing_id(share: Share) -> int | None:
    return share.evaluation_id or share.comparison_id or share.tool_id


def model_key(db, share: Share) -> str | None:
    return db.get(Model, share.model_id).key if share.model_id else None


def _out(db, share: Share) -> ShareOut:
    is_behind = False
    if share.kind == "comparison":
        now_it_is = db.get(SavedComparison, share.comparison_id)
        is_behind = (now_it_is.name, now_it_is.settings) != (share.name, share.settings)
    return ShareOut(
        number=share.id,
        id=thing_id(share),
        model=model_key(db, share),
        name=sharing.name_of(db, share),
        about=sharing.about(db, share),
        is_behind=is_behind,
        **{n: getattr(share, n) for n in ("key", "kind", "is_open", "created_by", "created_at")},
        people=share.people,
    )


def _find(db, project: Project, number: int) -> Share:
    """A share to change. Two changes at the same moment wait for each other."""
    share = db.get(Share, number, with_for_update=True) if sharing.is_an_id(number) else None
    if share is None or share.project_id != project.id or not sharing.thing_of(db, share):
        raise _not_shared()
    return share


def _not_shared():
    return fail(404, "not-found", "This is no longer shared.")


def _wanted(db, project: Project, body: ShareIn) -> dict:
    """The columns that say what is shared, once it is known that the project has it."""
    needs = {"project": (), "model": ("model",), "map": ("id", "model")}.get(body.kind, ("id",))
    if any(getattr(body, name) is None for name in needs):
        raise fail(422, "missing", f"Say which {body.kind} to share.")
    match body.kind:
        case "project":
            return {"what": "project"}
        case "model":
            found = find_model(db, project, body.model)
            return {"what": f"model:{found.id}", "model_id": found.id}
        case "evaluation":
            found = find_evaluation(db, project, body.id)
            if found.status != "succeeded":
                raise fail(409, "no-report", "Only a finished evaluation can be shared.")
            return {"what": f"evaluation:{found.id}", "evaluation_id": found.id}
        case "comparison":
            found = find_comparison(db, project, body.id)
            as_it_is = {"name": found.name, "settings": found.settings}
            return {"what": f"comparison:{found.id}", "comparison_id": found.id} | as_it_is
        case _:
            tool, model = find_tool(db, project, body.id), find_model(db, project, body.model)
            what = f"map:{tool.id}:{model.id}"
            return {"what": what, "tool_id": tool.id, "model_id": model.id, "view": body.view}


@router.get("", response_model=SharesOut)
def list_shares(project: Owned, db: Db):
    """Everything that is shared of this project, newest first."""
    query = select(Share).where(Share.project_id == project.id).order_by(Share.id.desc())
    found = [share for share in db.scalars(query) if sharing.thing_of(db, share)]
    return {"open_links": get_settings().open_links, "shares": [_out(db, s) for s in found]}


@router.post("", response_model=ShareOut, status_code=status.HTTP_201_CREATED)
def share(body: ShareIn, project: Owned, db: Db, caller: Caller, mailer: Mail, response: Response):
    """Share a thing: with a person, with anyone who has its link, or only make the link, which
    nobody can open yet. A thing has one link, so sharing it again changes who can open it. A map
    then opens as it was the last time that it was shared."""
    _refuse_open_links(body.is_open)
    email = _confirm_email(db, caller, body.email) if body.email is not None else None
    wanted = _wanted(db, project, body)
    query = select(Share).where(Share.project_id == project.id, Share.what == wanted["what"])
    query = query.with_for_update()
    found = db.scalar(query)
    if found is None:
        found = Share(
            key=_new_key(), project_id=project.id, kind=body.kind, created_by=caller.email, **wanted
        )
        db.add(found)
        try:
            db.flush()
            _record(db, caller, project, found, "share.started")
        except IntegrityError:  # another owner shared it in this same moment
            db.rollback()
            found = db.scalar(query)
            if found is None:
                raise fail(409, "try-again", "Someone else changed this. Try again.") from None
            response.status_code = status.HTTP_200_OK
    else:
        response.status_code = status.HTTP_200_OK
        if body.kind == "map" and body.view and body.view != found.view:
            found.view = body.view
            _record(db, caller, project, found, "share.updated")
    _open(db, caller, project, found, body.is_open)
    if email:
        _let_in(db, caller, project, found, email, mailer)
    db.commit()
    return _out(db, found)


def _refuse_open_links(is_open: bool | None) -> None:
    if is_open and not get_settings().open_links:
        message = "This Nexus only lets you share with people, by their email."
        raise fail(409, "no-open-links", message)


def _open(db, caller: Account, project: Project, share: Share, is_open: bool | None) -> None:
    """Let anyone who has the link open it, or only the people on the list."""
    if is_open is None or is_open == share.is_open:
        return
    share.is_open = is_open
    _record(db, caller, project, share, "share.link-on" if is_open else "share.link-off")


def _confirm_email(db, caller: Account, written: str) -> str:
    email = emails.tidy(written)
    if email == caller.email:
        raise fail(422, "yourself", "You can already see it.")
    has_account = db.scalar(select(Account.id).where(Account.email == email)) is not None
    if not has_account and (problem := emails.problem(email)):
        raise fail(422, "invalid-email", problem)
    return email


def _let_in(db, caller: Account, project: Project, share: Share, email: str, mailer) -> None:
    """Put a person on the list and tell them by mail, once.

    Nothing waits while the message is sent, so meanwhile another owner can stop sharing."""
    person = db.get(SharePerson, (share.id, email))
    if person is None:
        if len(share.people) >= MOST_PEOPLE:
            message = f"It can be shared with up to {MOST_PEOPLE} people. Add them to the project."
            raise fail(409, "too-many", message)
        person = SharePerson(share_id=share.id, email=email, added_by=caller.email, added_at=now())
        db.add(person)
        _record(db, caller, project, share, "share.person-added", email=email)
    db.commit()
    if person.sent_at is None and mailer and not emails.is_sample(email):
        try:
            mailer.send(_letter(db, share, caller, email))
            this_one = (SharePerson.share_id == share.id, SharePerson.email == email)
            db.execute(update(SharePerson).where(*this_one).values(sent_at=now()))
            db.commit()
        except MailProblem as no:
            # They can open it all the same, and the screen says that no message was sent.
            logger.warning("a share was not told by mail: %s", type(no).__name__)
    if db.get(Share, share.id, populate_existing=True) is None:
        raise _not_shared()


@router.patch("/{number}", response_model=ShareOut)
def change_share(number: int, body: SharePatch, project: Owned, db: Db, caller: Caller):
    """Open the link to anyone or close it, or share a comparison as it is now."""
    share = _find(db, project, number)
    _refuse_open_links(body.is_open)
    _open(db, caller, project, share, body.is_open)
    if body.is_updated and share.kind == "comparison":
        now_it_is = db.get(SavedComparison, share.comparison_id)
        share.name, share.settings = now_it_is.name, now_it_is.settings
        _record(db, caller, project, share, "share.updated")
    db.commit()
    return _out(db, share)


@router.post("/{number}/new-link", response_model=ShareOut)
def replace_link(number: int, project: Owned, db: Db, caller: Caller):
    """Make another link. The one before stops working for everyone."""
    share = _find(db, project, number)
    share.key = _new_key()
    _record(db, caller, project, share, "share.link-replaced")
    db.commit()
    return _out(db, share)


@router.post("/{number}/people", response_model=ShareOut)
def add_person(
    number: int, body: SharePersonIn, project: Owned, db: Db, caller: Caller, mailer: Mail
):
    """Let a person open it, and tell them by mail. Adding someone again only sends the message
    if it was not sent before."""
    email = _confirm_email(db, caller, body.email)
    share = _find(db, project, number)
    _let_in(db, caller, project, share, email, mailer)
    return _out(db, share)


def _letter(db, share: Share, caller: Account, email: str) -> Letter:
    name = " ".join(sharing.name_of(db, share).split())
    return Letter(
        to=email,
        subject=f"{caller.email} shared “{name}” with you in Nexus",
        text=(
            f"{caller.email} shared {IN_WORDS[share.kind]} “{name}” with you. You can look at it, "
            "and you cannot change anything.\n\n"
            f"Open it: {get_settings().portal_url.rstrip('/')}/s/{share.key}\n\n"
            f"Log in with this email, {email}. If you do not have an account yet, create it with "
            "this same email."
        ),
    )


@router.delete("/{number}/people/{email}", response_model=ShareOut)
def remove_person(number: int, email: str, project: Owned, db: Db, caller: Caller):
    share = _find(db, project, number)
    person = db.get(SharePerson, (share.id, emails.tidy(email)))
    if person is None:
        raise fail(404, "not-found", "It is not shared with that person.")
    db.delete(person)
    _record(db, caller, project, share, "share.person-removed", email=person.email)
    db.flush()
    db.refresh(share)  # before the commit: after it, another owner can stop sharing
    out = _out(db, share)
    db.commit()
    return out


@router.delete("/{number}", status_code=status.HTTP_204_NO_CONTENT)
def stop_sharing(number: int, project: Owned, db: Db, caller: Caller):
    """Nobody can open it any more. Sharing it again makes another link."""
    share = _find(db, project, number)
    _record(db, caller, project, share, "share.stopped")
    db.delete(share)
    db.commit()


def _record(db, caller: Account, project: Project, share: Share, action: str, **detail) -> None:
    detail |= {"kind": share.kind}
    name = sharing.name_of(db, share)
    audit.record(db, caller.email, action, project=project, target=name, **detail)


@received.get("", response_model=list[ReceivedShare])
def shared_with_me(db: Db, caller: Caller):
    """What other people let the caller see, newest first. It does not say of which project."""
    rows = db.execute(
        select(Share, SharePerson)
        .join(SharePerson, SharePerson.share_id == Share.id)
        .where(SharePerson.email == caller.email)
        .order_by(SharePerson.added_at.desc(), Share.id.desc())
    ).all()
    return [
        ReceivedShare(
            key=share.key,
            kind=share.kind,
            name=sharing.name_of(db, share),
            about=sharing.about(db, share),
            shared_by=person.added_by,
            shared_at=person.added_at,
            is_new=person.opened_at is None,
        )
        for share, person in rows
        if sharing.thing_of(db, share)
    ]

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy import delete, select

from nexus_api import audit, security
from nexus_api.config import get_settings
from nexus_api.deps import Caller, Db, bearer_token, fail
from nexus_api.models import Account, AccountSession
from nexus_api.schemas import Credentials, SessionOut, WhoAmI

router = APIRouter(prefix="/accounts", tags=["accounts"])

SAMPLE_SUFFIX = ".demo"  # the people of the sample projects; only the seed creates them


def _open_session(db, account: Account) -> SessionOut:
    token = security.new_token()
    expires = datetime.now(UTC) + timedelta(hours=get_settings().session_hours)
    db.execute(delete(AccountSession).where(AccountSession.expires_at <= datetime.now(UTC)))
    db.add(
        AccountSession(
            token_digest=security.token_digest(token), account_id=account.id, expires_at=expires
        )
    )
    return SessionOut(user=account.user_name, token=token, expires_at=expires)


@router.post("/sign-up", response_model=SessionOut, status_code=status.HTTP_201_CREATED)
def sign_up(body: Credentials, db: Db):
    user = body.user.strip()
    if not security.USER_PATTERN.match(user):
        raise fail(
            422,
            "invalid-user",
            "Use 3 to 64 letters, digits, dots, hyphens or underscores for the user.",
        )
    if user.lower().endswith(SAMPLE_SUFFIX):
        raise fail(422, "invalid-user", f"Names ending in {SAMPLE_SUFFIX} are for sample people.")
    if not security.MIN_PASSWORD_LENGTH <= len(body.password) <= security.MAX_PASSWORD_LENGTH:
        raise fail(422, "invalid-password", "Use a password of at least 8 characters.")
    if db.scalar(select(Account).where(Account.user_key == user.lower())):
        raise fail(409, "user-taken", "That user already exists.")
    account = Account(
        user_key=user.lower(),
        user_name=user,
        password_hash=security.hash_password(body.password, get_settings().password_iterations),
    )
    db.add(account)
    db.flush()
    session = _open_session(db, account)
    audit.record(db, user, "account.created", target=user)
    db.commit()
    return session


@router.post("/log-in", response_model=SessionOut)
def log_in(body: Credentials, db: Db):
    account = db.scalar(select(Account).where(Account.user_key == body.user.strip().lower()))
    # One answer for "no such user" and "wrong password", so users cannot be listed.
    if account is None or not security.verify_password(body.password, account.password_hash):
        raise fail(401, "wrong-credentials", "The user or the password is not right.")
    session = _open_session(db, account)
    db.commit()
    return session


@router.get("/session", response_model=WhoAmI)
def session(caller: Caller):
    return WhoAmI(user=caller.user_name)


@router.post("/log-out", status_code=status.HTTP_204_NO_CONTENT)
def log_out(db: Db, token: Annotated[str, Depends(bearer_token)]):
    db.execute(
        delete(AccountSession).where(AccountSession.token_digest == security.token_digest(token))
    )
    db.commit()

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from nexus_api import audit, emails, let_in, security
from nexus_api import sign_up as sign_up_codes
from nexus_api.config import get_settings
from nexus_api.deps import Caller, Db, bearer_token, fail
from nexus_api.mail import Mail
from nexus_api.models import Account, AccountSession
from nexus_api.schemas import CodeSent, ConfirmIn, Credentials, SessionOut, WhoAmI

router = APIRouter(prefix="/accounts", tags=["accounts"])
TAKEN = "That email already has an account. Log in."


def _open_session(db, account: Account) -> SessionOut:
    token = security.new_token()
    expires = datetime.now(UTC) + timedelta(hours=get_settings().session_hours)
    db.execute(delete(AccountSession).where(AccountSession.expires_at <= datetime.now(UTC)))
    db.add(
        AccountSession(
            token_digest=security.token_digest(token), account_id=account.id, expires_at=expires
        )
    )
    return SessionOut(email=account.email, token=token, expires_at=expires)


def _create(db, email: str, password_hash: str) -> SessionOut:
    account = Account(email=email, password_hash=password_hash)
    db.add(account)
    try:
        db.flush()
    except IntegrityError as no:  # the same person did it twice, at the same moment
        raise fail(409, "email-taken", TAKEN) from no
    session = _open_session(db, account)
    audit.record(db, email, "account.created", target=email)
    db.commit()
    return session


def _hash(password: str) -> str:
    return security.hash_password(password, get_settings().password_iterations)


def _check_new(db, email: str) -> None:
    if problem := emails.problem(email):
        raise fail(422, "invalid-email", problem)
    if db.scalar(select(Account).where(Account.email == email)):
        raise fail(409, "email-taken", TAKEN)


@router.post("/sign-up", response_model=SessionOut | CodeSent, status_code=201)
def sign_up(body: Credentials, db: Db, mailer: Mail, response: Response):
    """Send a code to the email. The account is created when it is confirmed.

    Without mail, an installation marked ``local`` creates it at once; the others refuse, unless
    whoever looks after Nexus answered for this email (``let_in``).
    """
    email = emails.tidy(body.email)
    _check_new(db, email)
    if not security.MIN_PASSWORD_LENGTH <= len(body.password) <= security.MAX_PASSWORD_LENGTH:
        raise fail(422, "invalid-password", "Use a password of at least 8 characters.")
    if let_in.was_expected(db, email):
        return _create(db, email, _hash(body.password))
    if mailer is not None:
        sign_up_codes.send_code(db, mailer, email, body.password)
        db.commit()
        response.status_code = status.HTTP_202_ACCEPTED
        return CodeSent()
    if get_settings().environment != "local":
        message = "Nexus cannot send mail yet, so nobody can sign up. Tell whoever looks after it."
        raise fail(503, "no-mail", message)
    return _create(db, email, _hash(body.password))


@router.post("/confirm", response_model=SessionOut, status_code=status.HTTP_201_CREATED)
def confirm_email(body: ConfirmIn, db: Db):
    """Create the account of someone who received the code."""
    email = emails.tidy(body.email)
    _check_new(db, email)
    return _create(db, email, sign_up_codes.confirm(db, email, body.password, body.code))


@router.post("/log-in", response_model=SessionOut)
def log_in(body: Credentials, db: Db):
    account = db.scalar(select(Account).where(Account.email == emails.tidy(body.email)))
    # One answer for "no such email" and "wrong password", so accounts cannot be listed.
    if account is None or not security.verify_password(body.password, account.password_hash):
        raise fail(401, "wrong-credentials", "The email or the password is not right.")
    session = _open_session(db, account)
    db.commit()
    return session


@router.get("/session", response_model=WhoAmI)
def session(caller: Caller):
    return WhoAmI(email=caller.email)


@router.post("/log-out", status_code=status.HTTP_204_NO_CONTENT)
def log_out(db: Db, token: Annotated[str, Depends(bearer_token)]):
    db.execute(
        delete(AccountSession).where(AccountSession.token_digest == security.token_digest(token))
    )
    db.commit()

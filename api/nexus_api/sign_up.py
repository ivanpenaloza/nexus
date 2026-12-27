"""Confirming that an email belongs to the person who signs up, with a code sent to it.

Without this step anyone could write a colleague's email, and read what was shared with them.
"""

import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from nexus_api import security
from nexus_api.config import get_settings
from nexus_api.deps import fail
from nexus_api.mail import Letter, Mailer, MailProblem, MailRefused
from nexus_api.models import EmailCode

LASTS = timedelta(minutes=15)
MOST_TRIES = 5
BETWEEN_CODES = timedelta(seconds=30)


def _aware(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)  # SQLite returns naive ones


def send_code(db: Session, mailer: Mailer, email: str, password: str) -> None:
    """Send a new code; the ones before stop working."""
    now, rounds = datetime.now(UTC), get_settings().password_iterations
    kept = db.get(EmailCode, email, with_for_update=True)
    if kept and _aware(kept.sent_at) > now - BETWEEN_CODES:
        raise fail(429, "too-soon", "A code was just sent. Wait half a minute to ask for another.")
    code = f"{secrets.randbelow(1_000_000):06d}"
    if kept is None:
        kept = EmailCode(email=email)
        db.add(kept)
    kept.password_hash = security.hash_password(password, rounds)
    kept.code_hash = security.hash_password(code, rounds)
    kept.sent_at, kept.expires_at, kept.tries = now, now + LASTS, 0
    text = (
        f"Your code for Nexus is {code}\n\n"
        "Write it on the screen where you are creating your account. It works for 15 minutes.\n\n"
        "If you did not ask for it, you can ignore this message: no account is created without "
        "the code."
    )
    try:
        mailer.send(Letter(email, f"{code} is your code for Nexus", text))
    except MailRefused as no:
        message = "Mail cannot be sent to this address yet. Tell whoever looks after Nexus."
        raise fail(422, "mail-refused", message) from no
    except MailProblem as no:
        message = "The code could not be sent. Try again in a moment."
        raise fail(503, "mail-unavailable", message) from no


def confirm(db: Session, email: str, password: str, code: str) -> str:
    """The hash of the password, once the code is right. The password is asked again, so that a
    code sent by someone else for this address cannot confirm a password they chose."""
    kept = db.get(EmailCode, email, with_for_update=True)
    if kept is None or _aware(kept.expires_at) <= datetime.now(UTC) or kept.tries >= MOST_TRIES:
        raise fail(410, "code-ended", "This code no longer works. Ask for another one.")
    kept.tries += 1
    is_right = security.verify_password(code.strip(), kept.code_hash)
    if not (security.verify_password(password, kept.password_hash) and is_right):
        db.commit()  # the try counts
        raise fail(422, "wrong-code", "That is not the code. Look at the last message we sent.")
    db.delete(kept)
    return kept.password_hash

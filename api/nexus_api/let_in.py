"""Lets a person create their account when the mail does not reach them.

Whoever looks after Nexus answers for that email, and only they can run it, on its computer:
``python -m nexus_api.let_in EMAIL``. On the server of AWS, ``scripts/server.sh account EMAIL``.
Then the person creates their account on the screen, with their own password and without a code:
once, and in the next hour. For everybody else the code by mail stays.
"""

import sys
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from nexus_api import audit, emails
from nexus_api.db import new_session
from nexus_api.models import Account, ExpectedPerson

LASTS = timedelta(hours=1)


def expect(db: Session, email: str) -> None:
    """Raises ``ValueError`` with the reason, in words for a person."""
    email = emails.tidy(email)
    if problem := emails.problem(email):
        raise ValueError(problem)
    if db.scalar(select(Account).where(Account.email == email)):
        raise ValueError("That email already has an account.")
    db.merge(ExpectedPerson(email=email, expires_at=datetime.now(UTC) + LASTS))
    audit.record(db, "system", "account.expected", target=email)
    db.commit()


def was_expected(db: Session, email: str) -> bool:
    """Only once: it takes it away, in the transaction that creates the account."""
    gone = delete(ExpectedPerson).where(
        ExpectedPerson.email == email, ExpectedPerson.expires_at > datetime.now(UTC)
    )
    return db.execute(gone.execution_options(synchronize_session=False)).rowcount == 1


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("Say the email of the person.")
    try:
        with new_session() as db:
            expect(db, sys.argv[1])
    except ValueError as no:
        sys.exit(str(no))
    print("They can create their account now, on the screen of Nexus. It works once, for one hour.")


if __name__ == "__main__":
    main()

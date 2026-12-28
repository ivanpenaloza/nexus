"""Creating an account when the mail does not reach the person, as on the server of AWS."""

from datetime import timedelta

import pytest
from sqlalchemy import func, select

from nexus_api import config
from nexus_api.db import new_session
from nexus_api.let_in import expect
from nexus_api.models import Account, AuditRecord, ExpectedPerson
from tests.test_accounts import ADA, error, sign_up


@pytest.fixture
def server(client, mail, monkeypatch):
    """A server whose mail does not accept the address of Ada."""
    monkeypatch.setenv("NEXUS_ENVIRONMENT", "dev")
    config.get_settings.cache_clear()
    mail.refuses.add("ada@bank.com")
    return client


def let_in(email: str) -> None:
    with new_session() as db:
        expect(db, email)


def test_a_person_that_is_expected_creates_their_account_on_the_screen(server, mail):
    assert error(sign_up(server)) == "mail-refused"
    let_in(" Ada@Bank.com ")
    made = sign_up(server)
    assert made.status_code == 201 and made.json()["token"]
    assert mail.sent == []
    assert server.post("/api/accounts/log-in", json=ADA).status_code == 200
    with new_session() as db:
        assert "account.expected" in list(db.scalars(select(AuditRecord.action)))


def test_it_is_only_for_that_email_and_only_once(server, mail):
    let_in("ada@bank.com")
    assert sign_up(server, email="ben@bank.com").status_code == 202  # with a code, as always
    assert len(mail.sent) == 1
    assert sign_up(server, password="short").status_code == 422  # and it is still expected
    assert sign_up(server).status_code == 201
    with new_session() as db:
        assert db.scalar(select(func.count()).select_from(ExpectedPerson)) == 0
        db.delete(db.scalar(select(Account).where(Account.email == "ada@bank.com")))
        db.commit()
    assert error(sign_up(server)) == "mail-refused"


def test_it_ends_after_an_hour(server):
    let_in("ada@bank.com")
    with new_session() as db:
        db.scalar(select(ExpectedPerson)).expires_at -= timedelta(hours=1, seconds=1)
        db.commit()
    assert error(sign_up(server)) == "mail-refused"


def test_who_has_an_account_or_cannot_have_one_is_not_expected(server):
    let_in("ada@bank.com")
    assert sign_up(server).status_code == 201
    for email in ("ada@bank.com", "ada", "ada@other.example", "lucia@nexus.example"):
        with pytest.raises(ValueError):
            let_in(email)


def test_two_at_the_same_moment_make_one_account(server, monkeypatch):
    let_in("ada@bank.com")
    assert sign_up(server).status_code == 201
    let_in("ben@bank.com")
    # As if the other one had not finished when this one looked.
    monkeypatch.setattr("nexus_api.routers.accounts._check_new", lambda db, email: None)
    monkeypatch.setattr("nexus_api.routers.accounts.let_in.was_expected", lambda db, email: True)
    assert error(sign_up(server)) == "email-taken"

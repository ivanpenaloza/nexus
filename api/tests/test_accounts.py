import re
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update

from nexus_api import config
from nexus_api.db import new_session
from nexus_api.models import Account, AccountSession, EmailCode
from tests.conftest import Person

ADA = {"email": "ada@bank.com", "password": "correct horse"}


def sign_up(client, **changes):
    return client.post("/api/accounts/sign-up", json=ADA | changes)


def confirm(client, code, **changes):
    return client.post("/api/accounts/confirm", json=ADA | {"code": code} | changes)


def error(answer):
    return answer.json()["detail"]["error"]


def later(**time):
    """As if this time had passed since the code was sent."""
    with new_session() as session:
        kept = session.scalar(select(EmailCode))
        kept.sent_at -= timedelta(**time)
        kept.expires_at -= timedelta(**time)
        session.commit()


def code_of(mail) -> str:
    return re.search(r"\b\d{6}\b", mail.sent[-1].text)[0]


def test_sign_up_log_in_and_log_out(client):
    ada = Person(client, "Ada")
    assert ada.get("/accounts/session").json() == {"email": "ada@bank.com"}

    again = client.post("/api/accounts/log-in", json=ADA | {"email": " ADA@Bank.com "})
    assert again.status_code == 200
    assert again.json()["email"] == "ada@bank.com"

    assert ada.post("/accounts/log-out").status_code == 204
    assert ada.get("/accounts/session").status_code == 401


def test_the_same_email_in_another_case_is_taken(client):
    Person(client, "ada")
    answer = sign_up(client, email="ADA@bank.com")
    assert answer.status_code == 409
    assert error(answer) == "email-taken"


def test_wrong_password_and_unknown_email_get_the_same_answer(client):
    Person(client, "ada")
    wrong = client.post("/api/accounts/log-in", json=ADA | {"password": "not this one"})
    unknown = client.post("/api/accounts/log-in", json=ADA | {"email": "nobody@bank.com"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_weak_passwords_are_refused(client):
    assert error(sign_up(client, password="short")) == "invalid-password"


@pytest.mark.parametrize(
    "email",
    [
        "ada",
        "a b@bank.com",
        "@bank.com",
        "ada@other.com",
        "ada@bank.com.evil.com",
        "ada@evilbank.com",
    ]
    + ["lucia@nexus.example", "ada@bank.com\nBcc: x@bank.com", "a" * 250 + "@bank.com"],
)
def test_only_complete_emails_of_the_accepted_domains(client, email):
    answer = sign_up(client, email=email)
    assert (answer.status_code, error(answer)) == (422, "invalid-email")
    assert "@bank.com" in answer.json()["detail"]["message"]


def test_sample_people_can_never_sign_up(client, monkeypatch):
    monkeypatch.setenv("NEXUS_EMAIL_DOMAINS", "nexus.example")
    config.get_settings.cache_clear()
    assert error(sign_up(client, email="lucia@nexus.example")) == "invalid-email"


def test_nobody_signs_up_until_the_domains_are_chosen(client, monkeypatch):
    monkeypatch.setenv("NEXUS_EMAIL_DOMAINS", "")
    config.get_settings.cache_clear()
    assert error(sign_up(client)) == "invalid-email"


def test_without_mail_only_a_local_installation_lets_people_in(client, monkeypatch):
    monkeypatch.setenv("NEXUS_ENVIRONMENT", "dev")
    config.get_settings.cache_clear()
    answer = sign_up(client)
    assert (answer.status_code, error(answer)) == (503, "no-mail")
    with new_session() as session:
        assert session.scalar(select(Account)) is None


def test_the_account_exists_only_after_the_code(client, mail):
    answer = sign_up(client, email="Ada@Bank.com")
    assert (answer.status_code, answer.json()) == (202, {"code_sent": True})
    assert [letter.to for letter in mail.sent] == ["ada@bank.com"]
    assert client.post("/api/accounts/log-in", json=ADA).status_code == 401

    made = confirm(client, code_of(mail))
    assert (made.status_code, made.json()["email"]) == (201, "ada@bank.com")
    assert client.post("/api/accounts/log-in", json=ADA).status_code == 200
    assert error(confirm(client, code_of(mail))) == "email-taken"


def test_the_code_is_never_answered_nor_kept_as_it_is(client, mail):
    answer = sign_up(client)
    with new_session() as session:
        kept = session.scalar(select(EmailCode))
    assert code_of(mail) not in answer.text + kept.code_hash
    assert "correct horse" not in kept.password_hash


def test_after_five_wrong_codes_the_right_one_does_not_work(client, mail):
    sign_up(client)
    right = code_of(mail)
    wrong = "000000" if right != "000000" else "111111"
    assert [error(confirm(client, wrong)) for _ in range(5)] == ["wrong-code"] * 5
    assert error(confirm(client, right)) == "code-ended"


def test_a_code_lasts_fifteen_minutes(client, mail):
    sign_up(client)
    later(minutes=15)
    answer = confirm(client, code_of(mail))
    assert (answer.status_code, error(answer)) == (410, "code-ended")


def test_a_new_code_replaces_the_one_before_after_a_short_wait(client, mail):
    sign_up(client)
    first = code_of(mail)
    assert (sign_up(client).status_code, len(mail.sent)) == (429, 1)
    later(seconds=31)
    assert sign_up(client).status_code == 202
    if code_of(mail) != first:
        assert error(confirm(client, first)) == "wrong-code"
    assert confirm(client, code_of(mail)).status_code == 201


def test_a_code_does_not_confirm_a_password_that_someone_else_chose(client, mail):
    """Mallory signs up with Ada's email. Ada gets the code, and it is no use for her password."""
    sign_up(client, password="password of mallory")
    assert error(confirm(client, code_of(mail))) == "wrong-code"
    assert client.post("/api/accounts/log-in", json=ADA).status_code == 401


@pytest.mark.parametrize("problem", ["refused", "down"])
def test_a_code_that_was_not_sent_is_said_and_can_be_asked_again(client, mail, problem):
    mail.is_down = problem == "down"
    mail.refuses = {"ada@bank.com"} if problem == "refused" else set()
    answer = sign_up(client)
    expected = {"refused": (422, "mail-refused"), "down": (503, "mail-unavailable")}[problem]
    assert (answer.status_code, error(answer)) == expected
    mail.is_down, mail.refuses = False, set()
    assert sign_up(client).status_code == 202


def test_a_code_for_nobody_is_refused(client, mail):
    assert error(confirm(client, "123456")) == "code-ended"


def test_passwords_are_stored_hashed_and_tokens_as_digests(client):
    ada = Person(client, "ada")
    with new_session() as session:
        account = session.scalar(select(Account))
        stored = session.scalar(select(AccountSession))
    assert account.password_hash.startswith("pbkdf2-sha256$")
    assert "correct horse" not in account.password_hash
    assert stored.token_digest != ada.token


def test_a_session_that_ended_opens_nothing(client):
    ada = Person(client, "ada")
    with new_session() as session:
        ended = datetime.now(UTC) - timedelta(minutes=1)
        session.execute(update(AccountSession).values(expires_at=ended))
        session.commit()
    assert ada.get("/accounts/session").status_code == 401


def test_nothing_but_sign_up_log_in_and_health_works_without_a_session(client):
    assert client.get("/api/health").json()["status"] == "ok"
    for path in ("/api/projects", "/api/catalog", "/api/accounts/session"):
        assert client.get(path).status_code == 401

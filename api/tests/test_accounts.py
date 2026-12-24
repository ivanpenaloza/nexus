from tests.conftest import Person


def test_sign_up_log_in_and_log_out(client):
    ada = Person(client, "Ada")
    assert ada.get("/accounts/session").json() == {"user": "Ada"}

    again = client.post("/api/accounts/log-in", json={"user": "ada", "password": "correct horse"})
    assert again.status_code == 200
    assert again.json()["user"] == "Ada"

    assert ada.post("/accounts/log-out").status_code == 204
    assert ada.get("/accounts/session").status_code == 401


def test_the_same_user_in_another_case_is_taken(client):
    Person(client, "ada")
    answer = client.post("/api/accounts/sign-up", json={"user": "ADA", "password": "correct horse"})
    assert answer.status_code == 409
    assert answer.json()["detail"]["error"] == "user-taken"


def test_wrong_password_and_unknown_user_get_the_same_answer(client):
    Person(client, "ada")
    wrong = client.post("/api/accounts/log-in", json={"user": "ada", "password": "not this one"})
    unknown = client.post("/api/accounts/log-in", json={"user": "nobody", "password": "whatever1"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_weak_passwords_and_odd_users_are_refused(client):
    short = client.post("/api/accounts/sign-up", json={"user": "ada", "password": "short"})
    assert short.json()["detail"]["error"] == "invalid-password"
    odd = client.post("/api/accounts/sign-up", json={"user": "a b", "password": "correct horse"})
    assert odd.json()["detail"]["error"] == "invalid-user"


def test_passwords_are_stored_hashed_and_tokens_as_digests(client):
    from sqlalchemy import select

    from nexus_api.db import new_session
    from nexus_api.models import Account, AccountSession

    ada = Person(client, "ada")
    with new_session() as session:
        account = session.scalar(select(Account))
        stored = session.scalar(select(AccountSession))
    assert account.password_hash.startswith("pbkdf2-sha256$")
    assert "correct horse" not in account.password_hash
    assert stored.token_digest != ada.token


def test_nothing_but_sign_up_log_in_and_health_works_without_a_session(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    for path in ("/api/projects", "/api/catalog", "/api/accounts/session"):
        assert client.get(path).status_code == 401

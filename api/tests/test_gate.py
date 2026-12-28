"""Who goes in to the VS Code of each person, asked by the gate in front of it."""

from datetime import timedelta
from urllib.parse import urlsplit

import pytest

from nexus_api import db
from nexus_api.making import editors, person_editors
from nexus_api.models import AccountSession
from nexus_api.security import token_digest
from tests.conftest import Person
from tests.fake_pods import cookie_of
from tests.test_datasets import working  # noqa: F401
from tests.test_editors_contract import BENCH, ForEach, answers
from tests.test_making import M, bank, ok, quick, ready, runner, studio  # noqa: F401

PORTAL = "http://localhost:5180"
PASS = "__Host-nexus-editor"


@pytest.fixture
def each(client, tmp_path, monkeypatch):
    made = ForEach(tmp_path, answers, monkeypatch)
    monkeypatch.setattr(editors, "_connect", lambda: made.editors)
    made.asked = cookie_of(monkeypatch)
    yield made
    made.close()


def person_of(person) -> int:
    with db.new_session() as session:
        return session.get(AccountSession, token_digest(person.token)).account_id


def entrance_of(person, each):
    bench = editors.Bench(person_of(person), BENCH.project, BENCH.model, token_digest(person.token))
    return each.editors.open(bench, "key")


def enter(client, entrance, origin=PORTAL):
    where = "/api/gate/enter?" + urlsplit(entrance.address).query
    return client.post(
        where, data=dict(entrance.fields), headers={"Origin": origin}, follow_redirects=False
    )


def pass_of(answer) -> str:
    return answer.headers["set-cookie"].split(";")[0].partition("=")[2]


def way(client, given: str):
    client.cookies.clear()
    return client.get("/api/gate/way", headers={"Cookie": f"{PASS}={given}"})


def test_each_person_goes_only_to_their_own(client, ada, each):
    ben = Person(client, "ben")
    for person in (ada, ben):
        answer = enter(client, entrance_of(person, each))
        assert answer.status_code == 303
        assert answer.headers["location"].startswith("/?folder=")
        for how in ("Secure", "HttpOnly", "SameSite=None", "Partitioned", "Path=/"):
            assert how in answer.headers["set-cookie"]
        number = person_of(person)
        for _ in range(2):
            found = way(client, pass_of(answer))
            assert found.status_code == 204
            assert found.headers["x-nexus-way"] == f"10.42.0.{number}:8080"
            assert found.headers["x-nexus-cookie"] == "code-server-session-nexus=%24argon"
    assert len(each.asked) == 2  # the password is said once to each one
    assert each.asked[0].password != each.asked[1].password


def test_it_closes_with_the_session(client, ada, each):
    given = pass_of(enter(client, entrance_of(ada, each)))
    ada.post("/accounts/log-out")
    assert way(client, given).status_code == 401


def test_a_ticket_is_only_for_a_minute_and_only_from_the_page_of_nexus(
    client, ada, each, monkeypatch
):
    entrance = entrance_of(ada, each)
    assert enter(client, entrance, origin="https://other.example").status_code == 403
    until, session, sign = entrance.fields["ticket"].split(".")
    for wrong in (f"{int(until) + 60}.{session}.{sign}", f"x.{session}.{sign}", "é", "..", "1"):
        other = editors.Entrance(entrance.address, {"ticket": wrong})
        assert enter(client, other).status_code == 403
    elsewhere = editors.Entrance("https://x/enter?to=https://other.example/", entrance.fields)
    assert enter(client, elsewhere).status_code == 403
    late = int(until) + timedelta(seconds=1).seconds
    monkeypatch.setattr(person_editors.time, "time", lambda: late)
    assert enter(client, entrance).status_code == 403


def test_a_ticket_is_not_a_pass_and_nobody_can_write_one(client, ada, each):
    entrance = entrance_of(ada, each)
    until, session, sign = entrance.fields["ticket"].split(".")
    for wrong in ("", session, f"{session}.{sign}", f"{session}.", "é.é", "."):
        got = client.get("/api/gate/way", headers={"Cookie": f"{PASS}={wrong}".encode()})
        assert got.status_code == 401, wrong


def test_a_vscode_that_is_not_on(client, ada, each):
    given = pass_of(enter(client, entrance_of(ada, each)))
    each.fake.close()
    assert way(client, given).status_code == 403


def test_where_vscode_is_one_for_everybody_there_is_no_gate(client, monkeypatch):
    monkeypatch.setattr(editors, "_connect", lambda: None)
    assert way(client, "a.b").status_code == 401


def test_a_person_opens_a_model_as_the_page_does(studio, client, each):  # noqa: F811
    entrance = editors.Entrance(**ok(studio.post(f"{M}/vscode")))
    assert way(client, pass_of(enter(client, entrance))).status_code == 204

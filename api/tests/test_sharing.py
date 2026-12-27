"""Sharing one thing, only to read. What matters most: nothing else can ever be seen."""

import json
import re

import httpx
import pytest
from sqlalchemy import select, update

from nexus_api import config
from nexus_api.db import new_session
from nexus_api.main import app
from nexus_api.models import Account, Evaluation, Share, SharePerson
from nexus_api.routers.evaluations import _without_records
from nexus_api.sharing import Reach, write_down
from nexus_api.training import MlflowRuns, get_source
from tests.conftest import Person, scored_csv
from tests.test_runs import FakeMlflow

P = "/projects/retail-risk"
S = f"{P}/shares"
CARDS = f"{P}/models/card-default"
KINDS = ("project", "model", "evaluation", "comparison", "map")
CITY = "west=-99.3&south=19.2&east=-98.9&north=19.6&level=2"

PROJECT, MODEL, REPORT, COMPARISON, MAP = ({kind} for kind in KINDS)
EVERY = set(KINDS)

# Every address of a share -> the kinds of share that reach it. Card default has evaluations 1 to
# 5 and 7; evaluation 6 is of another model, and 8 of another project. The report is number 5, the
# comparison has 3 and 5 (versions 1 and 3), and the map is number 3 (2 is of the other project).
REACH = {
    "": EVERY,
    "/project": EVERY,
    "/catalog": EVERY,
    "/borders/states": EVERY,
    "/borders/names": EVERY,
    "/borders/states/09": EVERY,
    "/models": PROJECT | MAP,
    "/models/card-default": PROJECT | MODEL,
    "/models/loans": PROJECT,
    "/models/secret": set(),
    "/models/card-default/places": PROJECT | MAP,
    "/models/loans/places": PROJECT,
    "/models/card-default/history": PROJECT | MODEL | COMPARISON,
    "/models/loans/history": PROJECT,
    "/models/card-default/runs": PROJECT | MODEL | COMPARISON,
    "/models/loans/runs": PROJECT,
    "/models/card-default/runs/run-3/curves": PROJECT | MODEL | COMPARISON,
    "/models/card-default/runs/run-2/curves": PROJECT | MODEL,
    "/models/card-default/runs/spare/curves": PROJECT | MODEL,
    "/evaluations": PROJECT,
    "/evaluations?model=card-default": PROJECT | MODEL,
    "/evaluations?model=loans": PROJECT,
    "/evaluations/5": PROJECT | MODEL | REPORT | COMPARISON,
    "/evaluations/3": PROJECT | MODEL | COMPARISON,
    "/evaluations/4": PROJECT | MODEL,
    "/evaluations/6": PROJECT,
    "/evaluations/8": set(),
    "/evaluations/99": set(),
    "/evaluations/5/margins?against=3": PROJECT | MODEL | COMPARISON,
    "/evaluations/5/margins?against=4": PROJECT | MODEL,
    "/evaluations/4/margins?against=5": PROJECT | MODEL,
    "/evaluations/5/margins?against=8": set(),
    "/comparisons": PROJECT,
    "/comparisons/1": PROJECT | COMPARISON,
    "/comparisons/2": PROJECT,
    "/tools": PROJECT | MAP,
    "/tools/3/areas?evaluation=7": PROJECT | MAP,
    "/tools/1/areas?evaluation=7": PROJECT,
    "/tools/3/areas?evaluation=6": PROJECT,
    "/evaluations/7/municipalities?state=09": PROJECT | MAP,
    "/evaluations/6/municipalities?state=09": PROJECT,
    f"/evaluations/7/hexagons?{CITY}": PROJECT | MAP,
    f"/evaluations/6/hexagons?{CITY}": PROJECT,
}


def evaluate(person, project: str, model: str, name: str) -> int:
    files = {"file": (f"{name}.csv", scored_csv(), "text/csv")}
    upload = person.post(f"/projects/{project}/uploads", files=files).json()["id"]
    columns = {"prediction": "score", "target": "defaulted", "id": "customer_id"}
    columns |= {"latitude": "lat", "longitude": "lng"}
    body = {"name": name, "model": model, "version": 1, "upload_id": upload, "columns": columns}
    made = person.post(f"/projects/{project}/evaluations", json=body).json()
    assert made["status"] == "succeeded", made
    return made["id"]


@pytest.fixture
def bank(ada, evaluated):
    """A project with more than what is shared, and another project beside it."""
    fake = FakeMlflow()
    fake.experiments = {"retail-risk/card-default": "7", "retail-risk/loans": "8"}
    fake.runs = [
        FakeMlflow.run(name, "7", name, {"max_depth": "3"}, auc=0.8)
        for name in ("run-1", "run-2", "run-3", "spare")
    ]
    source = MlflowRuns(httpx.Client(transport=httpx.MockTransport(fake), base_url="http://m"))
    app.dependency_overrides[get_source] = lambda: source
    for number in (1, 2, 3):
        linked = ada.put(f"{CARDS}/versions/{number}/training-run", json={"run": f"run-{number}"})
        assert linked.status_code == 200, linked.text
    loans = {"key": "loans", "name": "Loans", "model_type": "binary"}
    ada.post(f"{P}/models", json=loans)
    assert evaluate(ada, "retail-risk", "loans", "Loans in September") == 6
    assert evaluate(ada, "retail-risk", "card-default", "September 2026") == 7
    ada.post("/projects", json={"key": "secret", "name": "Secret plans"})
    ada.post("/projects/secret/models", json=loans | {"key": "secret"})
    assert evaluate(ada, "secret", "secret", "Secret") == 8
    for name, ids in (("Version 1 or 3?", [3, 5]), ("July", [1, 2])):
        settings = {"evaluations": ids, "baseline": ids[0], "charts": ["kpis"]}
        ada.post(f"{P}/comparisons", json={"name": name, "settings": settings})
    area = {"id": "a", "name": "Centre", "states": ["09", "15"]}
    streets = {"kind": "street_map", "name": "Streets", "settings": {"areas": [area]}}
    assert ada.post(f"{P}/tools", json=streets).json()["id"] == 3
    yield ada
    app.dependency_overrides.clear()


THINGS = {
    "project": {},
    "model": {"model": "card-default"},
    "evaluation": {"id": 5},
    "comparison": {"id": 1},
    "map": {"id": 3, "model": "card-default"},
}


def share(owner, kind: str = "evaluation", **changes) -> dict:
    made = owner.post(S, json={"kind": kind} | THINGS[kind])
    assert made.status_code in (200, 201), made.text
    if not changes:
        return made.json()
    return owner.patch(f"{S}/{made.json()['number']}", json=changes).json()


def add(owner, shared: dict, email: str):
    return owner.post(f"{S}/{shared['number']}/people", json={"email": email})


def look(client, shared: dict, path: str = "", person=None):
    headers = {"X-Nexus-Link": shared["key"]}
    if person:
        headers["Authorization"] = f"Bearer {person.token}"
    return client.get(f"/api/shared{path}", headers=headers)


def error(answer) -> str:
    return answer.json()["detail"]["error"]


# What each share reaches ------------------------------------------------------------------


@pytest.mark.parametrize("kind", KINDS)
def test_a_share_reaches_one_thing_and_nothing_else(client, bank, kind):
    shared = share(bank, kind, is_open=True)
    for path, kinds in REACH.items():
        answer = look(client, shared, path)
        if kind in kinds:
            assert answer.status_code == 200, (path, answer.text)
        else:
            assert answer.status_code == 404, (path, answer.text)
        # Not even the name of what is beside it.
        assert "Secret" not in answer.text, path
        if kind != "project":
            assert "retail-risk" not in answer.text and "Retail risk" not in answer.text, path
            assert "oans" not in answer.text, path


def test_every_endpoint_of_a_share_is_tried_and_only_reads(client):
    paths = {p: m for p, m in app.openapi()["paths"].items() if p.startswith("/api/shared")}
    tried = {f"/api/shared{path.partition('?')[0]}" for path in REACH}
    for template, methods in paths.items():
        assert set(methods) == {"get"}, template
        shape = re.compile(re.sub(r"\{\w+\}", "[^/]+", template))
        assert any(shape.fullmatch(path) for path in tried), f"{template} is not in REACH"


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
def test_nothing_can_be_changed_through_a_share(client, bank, method):
    headers = {"X-Nexus-Link": share(bank, "project", is_open=True)["key"]}
    for path in REACH:
        answer = client.request(method, f"/api/shared{path}", headers=headers, json={})
        assert answer.status_code == 405, path


def test_the_link_opens_nothing_of_the_project_itself(client, bank, grace):
    shared = share(bank, "project", is_open=True)
    add(bank, shared, grace.email)
    link = {"X-Nexus-Link": shared["key"]}
    for path in (P, f"{P}/models", f"{P}/evaluations/5", f"{P}/members", S, "/pipelines"):
        assert client.get(f"/api{path}", headers=link).status_code == 401, path
    signed = link | {"Authorization": f"Bearer {grace.token}"}
    for path in (P, f"{P}/models", f"{P}/evaluations/5", f"{P}/members", f"{P}/activity", S):
        assert client.get(f"/api{path}", headers=signed).status_code == 403, path
    assert grace.get("/projects").json() == []


@pytest.mark.parametrize("kind", KINDS)
def test_no_customer_no_author_and_no_failure_comes_out(client, bank, kind):
    with new_session() as db:
        failed = "ValueError: could not convert 'C0042' to float"
        db.execute(update(Evaluation).where(Evaluation.id == 4).values(error=failed))
        db.commit()
    shared = share(bank, kind, is_open=True)
    for path, kinds in REACH.items():
        if kind not in kinds:
            continue
        text = look(client, shared, path).text
        assert not re.search(r"\bC0\d{3}\b", text), path
        assert '"created_by":"ada' not in text, path
        assert path == "" or "ada@bank.com" not in text, path
    if kind == "project":
        full = bank.get(f"{P}/evaluations/7").json()["report"]["charts"]
        cut = look(client, shared, "/evaluations/7").json()["report"]["charts"]
        [one], [other] = ([c for c in charts if c["type"] == "map"] for charts in (full, cut))
        assert one["groups"] and other["groups"] == []


def test_the_reason_of_a_failure_is_not_said(client, bank):
    with new_session() as db:
        failed = {"status": "failed", "error": "could not convert 'C0042'", "report": None}
        db.execute(update(Evaluation).where(Evaluation.id == 5).values(**failed))
        db.commit()
    seen = look(client, share(bank, "model", is_open=True), "/evaluations/5").json()
    assert (seen["status"], seen["error"]) == ("failed", None)


def test_a_chart_with_a_point_for_each_customer_is_only_for_editors(client, bank, grace):
    losses = {"key": "losses", "name": "Losses", "model_type": "regression"}
    bank.post(f"{P}/models", json=losses)
    bank.post(f"{P}/models/losses/versions", json={"notes": ""})
    files = {"file": ("losses.csv", scored_csv(), "text/csv")}
    upload = bank.post(f"{P}/uploads", files=files).json()["id"]
    columns = {"prediction": "score", "target": "lat"}
    body = {"name": "Losses", "model": "losses", "version": 1, "upload_id": upload}
    made = bank.post(f"{P}/evaluations", json=body | {"columns": columns}).json()
    assert made["status"] == "succeeded", made
    path = f"/evaluations/{made['id']}"
    [points] = [c for c in bank.get(P + path).json()["report"]["charts"] if c["type"] == "scatter"]
    values = [str(value) for value in points["series"][0]["x"][:20]]

    bank.put(f"{P}/members", json={"email": grace.email, "role": "viewer"})
    thing = {"kind": "evaluation", "id": made["id"], "is_open": True}
    shared = [bank.post(S, json=thing).json(), share(bank, "project", is_open=True)]
    seen = [grace.get(P + path), *(look(client, one, path) for one in shared)]
    for answer in seen:
        charts = answer.json()["report"]["charts"]
        assert charts and all(chart["type"] != "scatter" for chart in charts)
        assert not any(value in answer.text for value in values)


def test_a_map_without_points_does_not_say_that_it_has_them():
    about = "24,000 records. Points are a sample of 2,000. 12 are in areas too small to show."
    chart = {"type": "map", "groups": [{"name": "0", "points": [{}]}], "description": about}
    [cut] = _without_records({"charts": [chart]})["charts"]
    assert cut["groups"] == []
    assert cut["description"] == "24,000 records. 12 are in areas too small to show."


def test_a_shared_comparison_only_knows_its_own_evaluations(client, bank):
    shared = share(bank, "comparison", is_open=True)
    history = look(client, shared, "/models/card-default/history").json()["evaluations"]
    assert [e["id"] for e in history] == [3, 5]
    runs = look(client, shared, "/models/card-default/runs").json()["runs"]
    assert {run["id"]: list(run["results"]) for run in runs} == {
        "run-1": ["august.csv"],
        "run-3": ["august.csv"],
    }
    assert len(bank.get(f"{CARDS}/runs").json()["runs"]) == 4


def test_a_comparison_stays_as_it_was_until_the_owner_shares_it_again(client, bank):
    shared = share(bank, "comparison", is_open=True)
    settings = {"evaluations": [3, 4, 5], "baseline": 3, "charts": ["kpis"]}
    bank.patch(f"{P}/comparisons/1", json={"settings": settings})
    assert look(client, shared, "/evaluations/4").status_code == 404
    seen = look(client, shared, "/comparisons/1").json()["settings"]["evaluations"]
    assert seen == [3, 5]

    [now] = bank.get(S).json()["shares"]
    assert now["is_behind"] is True
    updated = bank.patch(f"{S}/{now['number']}", json={"is_updated": True}).json()
    assert (updated["is_behind"], updated["about"]) == (False, "3 evaluations")
    assert look(client, shared, "/evaluations/4").status_code == 200


def test_a_new_name_of_a_comparison_waits_for_the_owner_too(client, bank, grace):
    shared = share(bank, "comparison", is_open=True)
    add(bank, shared, grace.email)
    bank.patch(f"{P}/comparisons/1", json={"name": "Private name"})

    def names() -> set[str]:
        seen = [look(client, shared), look(client, shared, "/comparisons/1")]
        return {answer.json()["name"] for answer in seen} | {grace.get("/shares").json()[0]["name"]}

    assert names() == {"Version 1 or 3?"}
    assert bank.get(S).json()["shares"][0]["is_behind"] is True
    updated = bank.patch(f"{S}/{shared['number']}", json={"is_updated": True}).json()
    assert updated["is_behind"] is False
    assert names() == {"Private name"}


def test_the_history_of_a_comparison_leaves_out_what_failed(client, bank):
    shared = share(bank, "comparison", is_open=True)
    with new_session() as db:
        failed = {"status": "failed", "report": None}
        db.execute(update(Evaluation).where(Evaluation.id == 3).values(**failed))
        db.commit()
    history = look(client, shared, "/models/card-default/history")
    assert history.status_code == 200
    assert [one["id"] for one in history.json()["evaluations"]] == [5]


def test_what_comes_later_is_seen_in_a_model_but_not_in_a_report(client, bank):
    model, report = share(bank, "model", is_open=True), share(bank, is_open=True)
    new = evaluate(bank, "retail-risk", "card-default", "October 2026")
    assert look(client, model, f"/evaluations/{new}").status_code == 200
    assert look(client, report, f"/evaluations/{new}").status_code == 404


@pytest.mark.parametrize(
    ("kind", "towns", "hexagons"),
    [("country_map", 404, 404), ("area_map", 404, 404), ("column_map", 404, 200)],
)
def test_a_map_gives_only_the_detail_that_it_draws(client, bank, kind, towns, hexagons):
    bank.patch(f"{P}/tools/3", json={"kind": kind})
    shared = share(bank, "map", is_open=True)
    answers = [
        look(client, shared, f"/evaluations/7/municipalities?{'state=09'}").status_code,
        look(client, shared, f"/evaluations/7/hexagons?{CITY}").status_code,
    ]
    assert answers == [towns, hexagons]


def test_a_map_opens_as_it_was_and_says_nothing_of_how_versions_were_made(client, bank):
    bank.post(f"{CARDS}/versions", json={"notes": "Private notes"})
    view = {"month": "2026-08", "state": "09"}
    body = {"kind": "map", "view": view} | THINGS["map"]
    made = bank.post(S, json=body).json()
    bank.patch(f"{S}/{made['number']}", json={"is_open": True})
    assert look(client, made).json()["view"] == view
    [model] = look(client, made, "/models").json()
    assert {(v["notes"], v["training_run"]) for v in model["versions"]} == {("", None)}
    assert bank.post(S, json=body | {"view": {"next": "x"}}).status_code == 422


# Who can open it -------------------------------------------------------------------------


def test_a_map_opens_as_it_was_the_last_time_that_it_was_shared(client, bank):
    body = {"kind": "map", "is_open": True} | THINGS["map"]
    first = bank.post(S, json=body | {"view": {"month": "2026-08"}}).json()
    again = bank.post(S, json=body | {"view": {"month": "2026-05", "kpi": "ks"}}).json()
    assert first["key"] == again["key"]
    assert look(client, first).json()["view"] == {"month": "2026-05", "kpi": "ks"}
    bank.post(S, json=body)  # from the list of what is shared, where no map is open
    assert look(client, first).json()["view"] == {"month": "2026-05", "kpi": "ks"}


def test_a_new_link_opens_for_nobody(client, bank, grace):
    shared = share(bank)
    assert (shared["is_open"], shared["people"]) == (False, [])
    assert look(client, shared).status_code == 401
    refused = look(client, shared, person=grace)
    assert (refused.status_code, error(refused)) == (403, "not-for-you")
    assert "grace@bank.com" in refused.json()["detail"]["message"]
    assert "August" not in refused.text


def test_a_person_on_the_list_opens_it_after_logging_in(client, bank, grace):
    shared = share(bank)
    [person] = add(bank, shared, " Grace@Bank.com ").json()["people"]
    assert (person["email"], person["opened_at"]) == ("grace@bank.com", None)
    [received] = grace.get("/shares").json()
    assert (received["name"], received["is_new"]) == ("August 2026", True)
    assert received["about"] == "Card default, version 3"
    assert "retail" not in json.dumps(received).lower()

    found = look(client, shared, person=grace).json()
    assert (found["kind"], found["id"], found["email"]) == ("evaluation", 5, "grace@bank.com")
    assert found["shared_by"] == "ada@bank.com"
    assert look(client, shared, "/evaluations/5", grace).status_code == 200
    assert look(client, shared).status_code == 401
    assert grace.get("/shares").json()[0]["is_new"] is False
    assert bank.get(S).json()["shares"][0]["people"][0]["opened_at"]


def test_anyone_opens_an_open_link_without_an_account(client, bank):
    shared = share(bank, is_open=True)
    assert look(client, shared).json()["email"] is None
    assert look(client, shared, "/evaluations/5").status_code == 200
    old = client.get(
        "/api/shared", headers={"X-Nexus-Link": shared["key"], "Authorization": "Bearer ended"}
    )
    assert old.status_code == 200  # a session that ended is like none


def test_one_request_shares_with_a_person_or_with_anyone(client, bank, grace):
    thing = {"kind": "evaluation"} | THINGS["evaluation"]
    with_grace = bank.post(S, json=thing | {"email": grace.email}).json()
    assert ([p["email"] for p in with_grace["people"]], with_grace["is_open"]) == (
        [grace.email],
        False,
    )
    with_anyone = bank.post(S, json=thing | {"is_open": True}).json()
    assert (with_anyone["key"], len(with_anyone["people"])) == (with_grace["key"], 1)
    assert look(client, with_anyone).status_code == 200
    assert bank.post(S, json=thing).json()["is_open"] is True  # nothing was asked about it
    bank.post(S, json=thing | {"is_open": False})
    assert look(client, with_anyone).status_code == 401


def test_a_member_of_the_project_opens_it_without_being_on_the_list(client, bank, grace):
    shared = share(bank)
    assert look(client, shared, person=grace).status_code == 403
    bank.put(f"{P}/members", json={"email": grace.email, "role": "viewer"})
    assert look(client, shared, person=grace).status_code == 200


def test_it_says_who_shared_it_with_each_person(client, bank, grace):
    shared = share(bank)
    bank.put(f"{P}/members", json={"email": grace.email, "role": "owner"})
    marta = Person(client, "marta")
    add(grace, shared, marta.email)
    assert marta.get("/shares").json()[0]["shared_by"] == grace.email
    assert look(client, shared, person=marta).json()["shared_by"] == grace.email


@pytest.mark.parametrize("path", ["", "/people/grace@bank.com"])
def test_opening_it_while_an_owner_takes_it_away_does_not_fail(bank, grace, path):
    shared = share(bank)
    add(bank, shared, grace.email)
    with new_session() as db:
        visitor = db.scalar(select(Account).where(Account.email == grace.email))
        reach = Reach(db, db.get(Share, shared["number"]), visitor)
        assert db.get(SharePerson, (shared["number"], grace.email))  # it was there a moment ago
        assert bank.delete(f"{S}/{shared['number']}{path}").status_code < 300
        write_down(reach)


def test_every_way_of_closing_it_works_at_once(client, bank, grace):
    shared = share(bank, is_open=True)
    path = f"{S}/{shared['number']}"
    add(bank, shared, grace.email)

    bank.patch(path, json={"is_open": False})
    assert look(client, shared).status_code == 401
    assert look(client, shared, person=grace).status_code == 200

    new = bank.post(f"{path}/new-link").json()
    assert new["key"] != shared["key"]
    assert error(look(client, shared, person=grace)) == "share-ended"
    assert look(client, new, person=grace).status_code == 200
    assert grace.get("/shares").json()[0]["key"] == new["key"]

    assert bank.delete(f"{path}/people/{grace.email}").json()["people"] == []
    assert look(client, new, "/evaluations/5", grace).status_code == 403
    assert grace.get("/shares").json() == []

    add(bank, new, grace.email)
    assert bank.delete(path).status_code == 204
    assert error(look(client, new, person=grace)) == "share-ended"
    assert grace.get("/shares").json() == []
    assert share(bank)["key"] != new["key"]


@pytest.mark.parametrize("key", [None, "", "not-a-key", "a" * 80])
def test_a_wrong_link_opens_nothing(client, bank, key):
    share(bank, is_open=True)
    answer = client.get("/api/shared", headers={} if key is None else {"X-Nexus-Link": key})
    assert (answer.status_code, error(answer)) == (404, "share-ended")


@pytest.mark.parametrize(("kind", "path"), [("map", "tools/3"), ("comparison", "comparisons/1")])
def test_what_is_removed_is_no_longer_shared(client, bank, grace, kind, path):
    shared = share(bank, kind, is_open=True)
    add(bank, shared, grace.email)
    bank.delete(f"{P}/{path}")
    assert error(look(client, shared)) == "share-ended"
    assert grace.get("/shares").json() == bank.get(S).json()["shares"] == []


def test_an_installation_can_refuse_open_links(client, bank, monkeypatch):
    shared = share(bank, is_open=True)
    monkeypatch.setenv("NEXUS_OPEN_LINKS", "false")
    config.get_settings.cache_clear()
    assert look(client, shared).status_code == 401
    assert bank.get(S).json()["open_links"] is False
    refused = bank.patch(f"{S}/{shared['number']}", json={"is_open": True})
    assert (refused.status_code, error(refused)) == (409, "no-open-links")
    assert bank.patch(f"{S}/{shared['number']}", json={"is_open": False}).status_code == 200


# Who can share ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", ["viewer", "editor", None])
def test_only_owners_share(client, bank, grace, role):
    shared = share(bank)
    if role:
        bank.put(f"{P}/members", json={"email": grace.email, "role": role})
    add(bank, shared, grace.email)
    path = f"{S}/{shared['number']}"
    tries = [
        grace.get(S),
        grace.post(S, json={"kind": "project"}),
        grace.patch(path, json={"is_open": True}),
        grace.post(f"{path}/new-link"),
        grace.post(f"{path}/people", json={"email": "friend@bank.com"}),
        grace.delete(f"{path}/people/{grace.email}"),
        grace.delete(path),
    ]
    assert [answer.status_code for answer in tries] == [403] * len(tries)
    assert len(bank.get(S).json()["shares"]) == 1


def test_only_what_the_project_has_can_be_shared(bank, grace):
    refused = [
        {"kind": "evaluation", "id": 8},
        {"kind": "model", "model": "secret"},
        {"kind": "comparison", "id": 9},
        {"kind": "map", "id": 2, "model": "card-default"},
        {"kind": "map", "id": 3, "model": "secret"},
    ]
    assert [bank.post(S, json=body).status_code for body in refused] == [404] * 5
    for body in ({"kind": "evaluation"}, {"kind": "map", "id": 2}, {"kind": "pipeline", "id": 1}):
        assert bank.post(S, json=body).status_code == 422
    grace.post("/projects", json={"key": "hers", "name": "Hers"})
    number = share(bank)["number"]
    assert grace.delete(f"/projects/hers/shares/{number}").status_code == 404


def test_the_same_thing_has_one_link(bank):
    assert share(bank)["key"] == share(bank)["key"] != share(bank, "model")["key"]
    assert len(bank.get(S).json()["shares"]) == 2


@pytest.mark.parametrize("email", ["ada@bank.com", "marta", "marta@other.com", "a@nexus.example"])
def test_who_could_never_open_it_is_not_added(bank, email):
    refused = bank.post(S, json={"kind": "evaluation", "email": email} | THINGS["evaluation"])
    assert refused.status_code == 422
    assert bank.get(S).json()["shares"] == []  # nothing was made, not even a link
    assert "share." not in bank.get(f"{P}/activity").text
    shared = share(bank)
    assert add(bank, shared, email).status_code == 422
    assert bank.get(S).json()["shares"][0]["people"] == []


def test_someone_without_an_account_finds_it_when_they_sign_up(client, bank):
    shared = share(bank)
    assert add(bank, shared, "marta@bank.com").status_code == 200
    marta = Person(client, "marta")
    assert [one["name"] for one in marta.get("/shares").json()] == ["August 2026"]


def test_every_change_is_written_down(bank):
    shared = share(bank, is_open=True)
    path = f"{S}/{shared['number']}"
    add(bank, shared, "marta@bank.com")
    bank.delete(f"{path}/people/marta@bank.com")
    bank.post(f"{path}/new-link")
    bank.patch(path, json={"is_open": False})
    bank.delete(path)
    log = bank.get(f"{P}/activity").json()[:7]
    assert [line["action"].removeprefix("share.") for line in reversed(log)] == [
        *("started", "link-on", "person-added", "person-removed"),
        *("link-replaced", "link-off", "stopped"),
    ]
    assert {line["target"] for line in log} == {"August 2026"}
    assert log[4]["detail"] == {"kind": "evaluation", "email": "marta@bank.com"}
    assert shared["key"] not in json.dumps(log)


# The message -----------------------------------------------------------------------------


def test_the_person_gets_a_message_with_the_link(bank, mail):
    shared = share(bank)
    [person] = add(bank, shared, "marta@bank.com").json()["people"]
    assert person["sent_at"]
    [letter] = mail.sent
    assert letter.to == "marta@bank.com"
    assert letter.subject == "ada@bank.com shared “August 2026” with you in Nexus"
    assert f"http://localhost:5180/s/{shared['key']}\n" in letter.text
    assert "etail" not in letter.text  # neither the name nor the key of the project
    add(bank, shared, "marta@bank.com")
    assert len(mail.sent) == 1


def test_without_a_message_it_is_shared_all_the_same(client, bank, grace, mail):
    shared = share(bank)
    mail.is_down = True
    [person] = add(bank, shared, grace.email).json()["people"]
    assert person["sent_at"] is None
    assert look(client, shared, person=grace).status_code == 200
    mail.is_down = False
    [person] = add(bank, shared, grace.email).json()["people"]
    assert person["sent_at"] and len(mail.sent) == 1


def test_people_of_the_sample_get_no_mail(client, bank, grace, mail):
    with new_session() as db:
        lucia = db.scalar(select(Account).where(Account.email == grace.email))
        lucia.email = "lucia@nexus.example"
        db.commit()
    assert add(bank, share(bank), "lucia@nexus.example").status_code == 200
    assert mail.sent == []


def test_a_share_has_a_limit_of_people(bank):
    shared = share(bank)
    with new_session() as db:
        same = {"share_id": shared["number"], "added_by": "ada@bank.com"}
        db.add_all(SharePerson(email=f"p{n}@x.com", **same) for n in range(50))
        db.commit()
    assert add(bank, shared, "marta@bank.com").status_code == 409


@pytest.mark.parametrize("gone", ["share", "person"])
def test_sharing_that_stops_while_the_message_is_sent_does_not_fail(bank, mail, gone):
    """Two owners at the same moment: one adds a person and the other takes it back."""
    shared = bank.post(S, json={"kind": "evaluation"} | THINGS["evaluation"]).json()
    path = f"{S}/{shared['number']}"
    send, codes = mail.send, []

    def and_meanwhile(letter):
        send(letter)
        taken = path if gone == "share" else f"{path}/people/eva@bank.com"
        codes.append(bank.delete(taken).status_code)

    mail.send = and_meanwhile
    added = add(bank, shared, "eva@bank.com")
    assert len(mail.sent) == 1
    if gone == "share":
        assert (codes, added.status_code) == ([204], 404)
        assert added.json()["detail"]["error"] == "not-found"
    else:
        assert (codes, added.status_code, added.json()["people"]) == ([200], 200, [])

"""What the assistant reads, the best version under a rule, and what never leaves Nexus."""

import json
import re
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import select, update

from nexus_api import db
from nexus_api.assistant import privacy, screens
from nexus_api.assistant.model import ToolCall
from nexus_api.assistant.tools import Work, as_text, over_time, tools_of, training
from nexus_api.assistant.tools import use as use_directly
from nexus_api.deps import fail
from nexus_api.models import Account, BlockRun, Evaluation, ModelVersion, PipelineRun
from tests.conftest import TODAY, turn
from tests.test_assistant import ask, chat_of
from tests.test_pipelines import start

RISK = {"project": "retail-risk"}


def use(person, model, name: str, /, **settings):
    """What a tool gives to the model, and what it shows in the chat."""
    model.script = [[(name, settings)], "ok"]
    events = ask(person, chat_of(person), "hola")
    result = model.results[-1]
    if result.is_error:
        return result.text, []
    return model.result(), [e for e in events if e["type"] in ("card", "go", "print")]


# The best version ----------------------------------------------------------------


def test_the_best_version_is_calculated_on_the_same_records(ada, model, evaluated):
    found, shown = use(ada, model, "best_version", **RISK, kpi="ks")
    assert [e["version"] for e in found["best_first"]] == [3, 2, 1]
    assert {e["name"] for e in found["best_first"]} == {"August 2026"}
    values = [e["kpis"]["ks"] for e in found["best_first"]]
    assert values == sorted(values, reverse=True)
    lead = found["lead_of_the_first_over_the_second"]
    assert lead["could_be_luck"] is False
    assert lead["from"] < lead["difference"] < lead["to"]
    card = shown[0]["card"]
    assert card["kind"] == "ranking"
    assert card["to"] == "/p/retail-risk/compare?ids=5,4,3"
    assert [row["id"] for row in card["rows"]] == [5, 4, 3]


def test_a_rule_with_a_limit_and_a_kpi_where_less_is_better(ada, model, evaluated):
    everything, _ = use(ada, model, "best_version", **RISK, kpi="calibration_error")
    order = [e["kpis"]["calibration_error"] for e in everything["best_first"]]
    assert order == sorted(order)

    limits = [{"kpi": "auc", "operator": "<", "value": 0.99}]
    found, shown = use(ada, model, "best_version", **RISK, kpi="ks", limits=limits)
    outside = [e["version"] for e in found["outside_the_limits"]]
    inside = [e["version"] for e in found["best_first"]]
    assert sorted(inside + outside) == [1, 2, 3]
    for e in found["best_first"]:
        assert e["kpis"]["auc"] < 0.99
    assert len(shown[0]["card"]["left_out"]) == len(outside)


def test_a_version_measured_only_on_other_records_is_not_ranked(ada, model, evaluated):
    with db.new_session() as session:  # version 1 was never measured on the ones of August
        session.delete(session.get(Evaluation, 3))
        session.commit()
    found, _ = use(ada, model, "best_version", **RISK, kpi="ks")
    assert [e["version"] for e in found["best_first"]] == [3, 2]
    assert found["not_measured_on_these_records"] == ["Card default v1"]


def test_a_tie_can_be_luck(ada, model, evaluated):
    found, _ = use(ada, model, "best_version", **RISK, kpi="ks", records_to="2026-07-31")
    assert found["lead_of_the_first_over_the_second"]["could_be_luck"] is True


@pytest.mark.parametrize(
    ("kpi", "words"), [("nope", "There is no KPI called nope"), ("event_rate", "describes")]
)
def test_rules_that_make_no_sense(ada, model, evaluated, kpi, words):
    said, _ = use(ada, model, "best_version", **RISK, kpi=kpi)
    assert words in said


def test_choosing_versions_by_year_stage_and_number(ada, model, evaluated):
    with db.new_session() as session:
        old = session.scalar(select(ModelVersion).where(ModelVersion.version == 1))
        old.created_at = old.created_at.replace(year=2024)
        session.execute(
            update(ModelVersion).where(ModelVersion.version == 2).values(stage="production")
        )
        session.commit()
        year = session.scalar(select(ModelVersion).where(ModelVersion.version == 3)).created_at.year

    def versions(**choice):
        found, _ = use(ada, model, "choose_evaluations", **RISK, **choice)
        return [e["version"] for e in found["on_the_same_records"]]

    assert versions(made_in_year=year) == [2, 3]
    assert versions(versions=[1, 3]) == [1, 3]
    assert versions(stage="production") == [2]
    assert versions(made_in_year=1999) == []


def test_what_a_version_left_out_was_measured_on(ada, model, evaluated):
    """So that nobody says that it has only one evaluation, or that it cannot be compared."""
    with db.new_session() as session:
        session.delete(session.get(Evaluation, 3))  # version 1 on the records of August
        session.commit()
    found, _ = use(ada, model, "choose_evaluations", **RISK)
    assert [e["version"] for e in found["on_the_same_records"]] == [2, 3]
    (left_out,) = found["not_on_those_records"]
    assert (left_out["version"], left_out["measured_on"]) == (1, ["July 2026"])
    assert "can still share older ones" in found["note"]


# Reading ----------------------------------------------------------------


def test_every_time_is_in_the_zone_of_the_person():
    """The real model once turned 07:00 in Mexico City into 01:00."""
    at = datetime(2026, 12, 27, 13, 0, 1, 5, tzinfo=UTC)
    said = as_text({"next": "2026-12-27T13:00:00Z", "at": at, "day": "2026-12-27", "id": "7Z"})
    assert json.loads(said) == {
        "next": "2026-12-27 07:00",
        "at": "2026-12-27 07:00",
        "day": "2026-12-27",
        "id": "7Z",
    }


def test_the_training_run_of_a_version_is_found_among_many(ada, model, evaluated, monkeypatch):
    def run(number: int) -> dict:
        at = datetime(2026, 11, 1, 18, tzinfo=UTC) + timedelta(days=number)
        made = {2: 3}.get(number)
        return {"id": f"r{number}", "name": f"Run {number}", "version": made, "started_at": at} | {
            "settings": {"max_depth": number},
            "results": {},
        }

    runs = {"connected": True, "kpis": [], "runs": [run(n) for n in range(20, 0, -1)]}
    monkeypatch.setattr(training, "list_runs", lambda *_: runs)
    found, _ = use(ada, model, "training_runs", **RISK, version=3)  # without the model's key
    assert [r["settings"] for r in found["runs"]] == [{"max_depth": 2}]
    assert (found["total"], found["shown_here"]) == (20, 1)
    assert found["runs_that_made_a_version"] == [{"version": 3, "run": "r2"}]
    assert len(found["runs_each_day"]) == 20
    assert found["runs_each_day"]["2026-11-02"] == 1


@pytest.mark.parametrize("tool", ["training_runs", "evaluations", "choose_evaluations"])
def test_a_wrong_model_is_answered_with_the_right_ones(ada, model, evaluated, tool):
    said, _ = use(ada, model, tool, **RISK, model="credit-default")
    assert said == "There is no such model in this project. Its models are: card-default."


def test_comparing_shows_a_chart_with_its_link(ada, model, evaluated):
    found, shown = use(ada, model, "compare_evaluations", **RISK, evaluations=[4, 5])
    assert found["same_records"] is True
    assert found["differences_with_the_first"][0]["kpis"]["ks"]["difference"] > 0
    card = shown[0]["card"]
    assert (card["kind"], card["to"]) == ("comparison", "/p/retail-risk/compare?ids=4,5")
    assert [len(kpi["values"]) for kpi in card["kpis"]] == [2] * 4
    said, _ = use(ada, model, "compare_evaluations", **RISK, evaluations=[4])
    assert said.startswith("It was not used.")


YEAR = {"records_from": "2026-01-01", "records_to": "2026-12-31"}


def test_all_the_evaluations_of_a_year_are_compared(ada, model, evaluated):
    """Also those of a version that was made in another year."""
    with db.new_session() as session:
        old = session.scalar(select(ModelVersion).where(ModelVersion.version == 1))
        old.created_at = old.created_at.replace(year=2024)
        session.commit()
    found, shown = use(ada, model, "compare_over_time", **RISK, **YEAR)
    assert found["evaluations_compared"] == 5
    assert {e["evaluation"] for e in found["evaluations"]} == {1, 2, 3, 4, 5}
    assert [(v["version"][-2:], v["evaluations"]) for v in found["each_version"]] == [
        ("v1", 2),
        ("v2", 2),
        ("v3", 1),
    ]
    assert found["left_out"] == []
    card = shown[0]["card"]
    assert (card["kind"], card["title"]) == ("over_time", "5 evaluations of Card default")
    assert sorted(e["id"] for e in card["evaluations"]) == [1, 2, 3, 4, 5]
    assert {len(kpi["values"]) for kpi in card["kpis"]} == {5}
    assert "event_rate" not in {kpi["name"] for kpi in card["kpis"]}
    for kpi in card["kpis"]:  # each value beside its own evaluation
        for one, value in zip(card["evaluations"], kpi["values"], strict=True):
            report = ada.get(f"/projects/retail-risk/evaluations/{one['id']}").json()["report"]
            assert value == next(k["value"] for k in report["kpis"] if k["name"] == kpi["name"])


def test_two_versions_are_compared_only_on_the_same_records(ada, model, evaluated):
    with db.new_session() as session:
        session.delete(session.get(Evaluation, 3))  # version 1 on the records of August
        session.commit()
    found, _ = use(ada, model, "compare_over_time", **RISK, **YEAR, kpis=["ks"])
    against = found["versions_against_each_other"]
    pairs = [(p["version"][-2:], p["against"][-2:]) for p in against["newest_first"]]
    assert pairs == [("v3", "v2"), ("v2", "v1")]
    newest, other = against["newest_first"]
    assert newest["on_the_same_records"] == ["August 2026"]
    assert (newest["kpis"]["ks"]["better_in"], newest["kpis"]["ks"]["of"]) == (1, 1)
    assert (newest["luck"]["only_in"], other["luck"]["only_in"]) == ("August 2026", "July 2026")
    assert newest["luck"]["kpis"]["ks"]["could_be_luck"] is False
    assert other["luck"]["kpis"]["ks"]["could_be_luck"] is True
    assert other["on_the_same_records"] == ["July 2026"]
    assert other["kpis"]["ks"] == {
        "better_in": 0,
        "worse_in": 0,
        "of": 1,
        "average_difference": 0.0,
    }
    assert against["never_measured_on_the_same_records"] == ["Card default v3 and Card default v1"]


def test_what_is_not_in_the_chart_is_said(ada, model, evaluated):
    with db.new_session() as session:
        session.get(Evaluation, 5).data_from = session.get(Evaluation, 5).data_to = None
        session.commit()
    asked = {"records_from": "2026-07-10", "records_to": "2026-12-31"}
    found, shown = use(ada, model, "compare_over_time", **RISK, **asked)
    assert "nothing to follow over time" in found["problem"]
    assert shown == []
    why = {one["evaluation"]: one["why"] for one in found["left_out"]}
    part = "only a part of its records is of this period"
    assert why == {1: part, 2: part, 5: "it does not say the days of its records"}

    found, shown = use(ada, model, "compare_over_time", **RISK)  # of any time
    assert found["evaluations_compared"] == 4
    assert [one["version"] for one in shown[0]["card"]["left_out"]] == ["Card default v3"]


def test_more_than_eight_are_compared_and_open_their_model(ada, model, evaluated):
    with db.new_session() as session:
        some = session.get(Evaluation, 5)
        columns = [c.name for c in Evaluation.__table__.columns if c.name != "id"]
        given = {name: getattr(some, name) for name in columns}
        for month in range(1, 7):
            days = {"data_from": date(2026, month, 1), "data_to": date(2026, month, 28)}
            session.add(Evaluation(**given | days | {"name": f"Month {month}"}))
        session.commit()
    found, shown = use(ada, model, "compare_over_time", **RISK, **YEAR)
    assert found["evaluations_compared"] == 11
    card = shown[0]["card"]
    assert len(card["evaluations"]) == 11
    assert (card["to"], card["opens"]) == ("/p/retail-risk/models/card-default", "Card default")
    assert "cannot open with these 11" in found["screen_compare"]
    chosen, _ = use(ada, model, "choose_evaluations", **RISK, **YEAR)
    assert chosen["evaluations_that_fit"] == 11
    assert "use compare_over_time" in chosen["note"]


def test_a_version_is_not_called_better_in_every_kpi_when_it_is_not(ada, model, evaluated):
    """The real model once said so after it read only the main four."""
    found, shown = use(ada, model, "compare_over_time", **RISK, **YEAR)
    newest = found["versions_against_each_other"]["newest_first"][0]
    assert set(newest["kpis"]) == {kpi["name"] for kpi in shown[0]["card"]["kpis"]}
    worse = [name for name, kpi in newest["kpis"].items() if kpi["worse_in"]]
    assert newest["kpis_where_it_was_worse_some_time"] == worse


def test_a_period_without_evaluations_says_which_ones_there_are(ada, model, evaluated):
    asked = {"records_from": "2025-01-01", "records_to": "2025-12-31"}
    found, shown = use(ada, model, "compare_over_time", **RISK, **asked)
    assert found["problem"].startswith("No evaluation fits")
    assert found["this_project_has"] == [
        {
            "model": "Card default",
            "evaluations_from": "2026-07-01",
            "evaluations_to": "2026-08-31",
        }
    ]
    assert shown == []


def test_luck_that_was_not_calculated_is_said(ada, model, evaluated, monkeypatch):
    monkeypatch.setattr(over_time, "MOST_LUCK", 1)
    found, _ = use(ada, model, "compare_over_time", **RISK, **YEAR)
    first, *others = found["versions_against_each_other"]["newest_first"]
    assert first["luck"]["only_in"] == "August 2026"
    assert len(others) == 2
    assert all(one["luck"].startswith("Not calculated") for one in others)


def test_comparing_only_some_over_time(ada, model, evaluated):
    found, shown = use(ada, model, "compare_over_time", **RISK, evaluations=[2, 4])
    assert found["evaluations_compared"] == 2
    assert shown[0]["card"]["to"] == "/p/retail-risk/compare?ids=2,4"
    said, _ = use(ada, model, "compare_over_time", **RISK, kpis=["nope"])
    assert said.startswith("There is no KPI called nope. There are: ")


def test_every_reading_tool_answers(ada, model, evaluated, daily, airflow):
    number = start(ada, daily)
    turn(airflow, 2)
    pipeline = RISK | {"pipeline": "card-default-daily"}
    rules = {"columns": [{"name": "customer", "kind": "id"}], "key": ["customer"]}
    made = ada.post("/projects/retail-risk/datasets", json={"name": "Bureau", "rules": rules})
    assert made.status_code == 201, made.text
    asked = {
        "projects": {},
        "read_project": RISK,
        "evaluations": RISK | {"model": "card-default"},
        "read_evaluation": RISK | {"evaluation": 5},
        "evaluation_by_state": RISK | {"evaluation": 5, "kpi": "ks"},
        "choose_evaluations": RISK,
        "compare_evaluations": RISK | {"evaluations": [4, 5]},
        "compare_over_time": RISK,
        "best_version": RISK | {"kpi": "auc"},
        "training_runs": RISK | {"model": "card-default"},
        "model_in_the_making": RISK | {"model": "card-default"},
        "pipelines": {},
        "read_pipeline": pipeline,
        "read_run": pipeline | {"run": number},
        "read_data": RISK,
        "read_table": RISK | {"table": "bureau"},
        "calendar": {"first": str(TODAY), "last": str(TODAY)},
        "engine": {},
        "activity": RISK,
        "find": {"words": "card"},
        "open_screen": {"screen": "engine"},
        "shared_with_me": {},
        "print_screen": RISK | {"screen": "evaluation", "evaluation": 5},
    }
    names = {t.name for t in tools_of("orchestrator", "models", "training", "pipelines")}
    assert set(asked) == {n for n in names if not n.startswith("propose_")} - {"training_curves"}
    for name, settings in asked.items():
        found, _ = use(ada, model, name, **settings)
        assert found and not isinstance(found, str), (name, found)


def test_names_are_found_without_accents_or_keys(ada, model, evaluated):
    found, _ = use(ada, model, "find", words="Cárd Default")
    assert found["found"][0] == {
        "kind": "model",
        "model": "card-default",
        "name": "Card default",
        "project": "retail-risk",
    }


# Only what the person can see ----------------------------------------------------------------


def test_every_tool_refuses_a_project_of_others(ada, grace, model, evaluated):
    """Each tool with a project, given one of someone else."""
    checked = 0
    for tool in tools_of("orchestrator", "models", "training", "pipelines"):
        if "project" not in tool.asked.model_fields:
            continue
        given = {"project": "retail-risk", "model": "card-default", "pipeline": "x", "run": 1}
        given |= {"evaluation": 5, "evaluations": [4, 5], "comparison": 1, "kpi": "ks"}
        given |= {"screen": "evaluation", "schedule": "0 9 * * *", "title": "x", "table": "x"}
        if tool.name == "training_curves":
            given["run"] = "abc"
        given = {k: v for k, v in given.items() if k in tool.asked.model_fields}
        said, shown = use(grace, model, tool.name, **given)
        assert said == "You are not a member of this project.", tool.name
        assert shown == []
        checked += 1
    assert checked >= 20


def test_what_was_shared_is_told_without_emails_or_the_project(ada, grace, model, evaluated):
    body = {"kind": "evaluation", "id": 5}
    number = ada.post("/projects/retail-risk/shares", json=body).json()["number"]
    email = {"email": grace.email}
    ada.post(f"/projects/retail-risk/shares/{number}/people", json=email)
    found, _ = use(grace, model, "shared_with_me")
    [one] = found["shared_with_the_person"]
    assert (one["kind"], one["name"], one["about"]) == (
        *("report", "August 2026"),
        "Card default, version 3",
    )
    assert one["opened_before"] is False
    assert "@" not in str(found) and "retail" not in str(found).lower()
    assert use(ada, model, "shared_with_me")[0]["how_many"] == 0


def test_lists_only_have_the_projects_of_the_person(ada, grace, model, evaluated, daily, airflow):
    for name, settings in {
        "projects": {},
        "pipelines": {},
        "find": {"words": "card"},
        "calendar": {"first": str(TODAY), "last": str(TODAY)},
        "engine": {},
    }.items():
        use(grace, model, name, **settings)
        assert "retail-risk" not in model.results[-1].text, name


# What never leaves Nexus ----------------------------------------------------------------


def test_no_customer_reaches_the_model(ada, model, evaluated, daily, airflow):
    """Neither their numbers, nor places with fewer than 5 of them."""
    number = start(ada, daily)
    turn(airflow, 2)
    with db.new_session() as session:
        run = session.scalar(select(PipelineRun))
        block = session.scalar(select(BlockRun))
        run.state = block.state = "failed"
        block.message = "could not read 'Ana Pérez' (C000123), ana@example.com, tel 5512345678"
        session.commit()
    pipeline = RISK | {"pipeline": "card-default-daily"}
    use(ada, model, "read_run", **pipeline, run=number)
    use(ada, model, "read_pipeline", **pipeline)
    use(ada, model, "pipelines")
    use(ada, model, "calendar", first=str(TODAY), last=str(TODAY))
    for tool in ("read_evaluation", "evaluation_by_state"):
        use(ada, model, tool, **RISK, evaluation=5, **({"kpi": "ks"} if "state" in tool else {}))
    found = model.result()
    assert [place["state"] for place in found["states"]] == ["Ciudad de México"]
    assert privacy.HIDDEN in model.heard
    for private in ("Ana Pérez", "C000", "ana@example.com", "5512345678", "customer_id", "Colima"):
        assert private not in model.heard, private


def test_a_customer_written_in_the_chat_does_not_reach_the_model(ada, model):
    chat = chat_of(ada)
    model.script = ["No.", "No."]
    ask(ada, chat, "¿qué pasa con C0001234, ana@example.com, en la versión 3 de 2026?")
    ask(ada, chat, "¿y con el 5512345678?")
    for private in ("C0001234", "ana@example.com", "5512345678"):
        assert private not in model.heard
    assert "en la versión 3 de 2026?" in model.heard
    mine = ada.get(f"/assistant/chats/{chat}").json()["messages"]
    assert "C0001234" in mine[0]["text"]  # the person still sees what they wrote


@pytest.mark.parametrize(
    ("text", "kept"),
    [
        ("449 of 2,841 rows (15.8%) have no state", True),
        ("card-default-2026-08.csv of 2026-08-31", True),
        ("KS fell from 47.4% to 45.4%", True),
        ("customer C0001234", False),
        ("cuenta 4152313312345678", False),
        ("write to ana.perez@example.com.mx", False),
    ],
)
def test_the_filter_keeps_measures_and_hides_people(text, kept):
    assert (privacy.clean(text) == text) is kept


# Screens ----------------------------------------------------------------


def test_the_screens_are_the_ones_of_the_portal():
    app = (Path(__file__).parents[2] / "portal/src/app.tsx").read_text()
    routes = {path for path in re.findall(r'<Route\s+path="([^"]+)"', app) if path != "*"}
    known = {path.replace(":evaluation", ":id") for path in screens.PATHS.values()}
    assert known == routes
    page = (Path(__file__).parents[2] / "portal/src/pages/project-page.tsx").read_text()
    tabs = re.search(r"const TABS = \[(.*?)\]", page)[1]
    assert re.findall(r"'(\w+)'", tabs) == list(screens.Tab.__args__)


@pytest.mark.parametrize(
    ("place", "to"),
    [
        ({"screen": "schedules"}, "/schedules"),
        ({"screen": "shared"}, "/shared"),
        (RISK | {"screen": "project", "tab": "activity"}, "/p/retail-risk?tab=activity"),
        (RISK | {"screen": "model", "model": "card-default"}, "/p/retail-risk/models/card-default"),
        (RISK | {"screen": "compare", "evaluations": [5, 4]}, "/p/retail-risk/compare?ids=5,4"),
        (RISK | {"screen": "evaluation", "evaluation": 2}, "/p/retail-risk/evaluations/2"),
    ],
)
def test_opening_a_screen(ada, model, evaluated, place, to):
    _, shown = use(ada, model, "open_screen", **place)
    assert (shown[0]["type"], shown[0]["to"]) == ("go", to)


@pytest.mark.parametrize(
    "place",
    [
        {"screen": "https://example.com"},
        {"screen": "model"},
        RISK | {"screen": "model", "model": "../../engine"},
        RISK | {"screen": "evaluation", "evaluation": 99},
        RISK | {"screen": "compare", "evaluations": [1]},
        {"screen": "projects", "to": "/elsewhere"},
    ],
)
def test_no_other_address_can_be_opened(ada, model, evaluated, place):
    model.script = [[("open_screen", place)], "ok"]
    events = ask(ada, chat_of(ada), "abre")
    assert model.results[-1].is_error
    assert not [e for e in events if e["type"] == "go"]


def test_printing(ada, model, evaluated):
    _, shown = use(ada, model, "print_screen", **RISK, screen="compare", evaluations=[4, 5])
    assert shown == [
        {"type": "print", "to": "/p/retail-risk/compare?ids=4,5", "title": "Compare 2 evaluations"}
    ]


def test_no_email_reaches_the_ai(ada, grace, model, daily):
    """Not of the person who asks, of who made or changed each thing, nor in a refusal."""
    ada.put("/projects/retail-risk/members", json={"email": grace.email, "role": "viewer"})
    everyone = [
        t for who in ("orchestrator", "models", "training", "pipelines") for t in tools_of(who)
    ]
    asked = [
        ("activity", RISK),
        ("read_project", RISK),
        ("read_pipeline", RISK | {"pipeline": "card-default-daily"}),
    ]
    with db.new_session() as session:
        caller = session.scalar(select(Account).where(Account.email == ada.email))
        work = Work(session, caller)
        read = [use_directly(work, ToolCall("1", name, given), everyone) for name, given in asked]
        assert not any(answer.is_error for answer in read)
    said = " ".join(answer.text for answer in read)
    assert '"ada"' in said and '"grace"' in said
    ask(ada, chat_of(ada), "What did grace@bank.com do?", "/p/retail-risk")
    talk = model.talks[-1]
    assert '"person": "ada"' in " ".join(talk.heard)
    assert "@bank.com" not in said + repr(talk.heard) + repr(talk.before)


def test_a_mistake_told_to_the_ai_has_no_email():
    def refuse(*_):
        raise fail(403, "not-yours", "grace@bank.com created the pipeline.")

    [tool] = [t for t in tools_of("pipelines") if t.name == "activity"]
    call = ToolCall("1", "activity", RISK)
    answer = use_directly(
        Work(SimpleNamespace(rollback=lambda: None), None), call, [replace(tool, run=refuse)]
    )
    assert (answer.text, answer.is_error) == ("grace created the pipeline.", True)

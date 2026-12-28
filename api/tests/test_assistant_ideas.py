"""The questions that the chat offers on each screen: only ones that have an answer there."""

import pytest
from sqlalchemy import select, update

from nexus_api import db
from nexus_api.assistant import ideas, screens
from nexus_api.models import Account, Evaluation, ModelVersion, Pipeline, PipelineRun
from tests.conftest import turn
from tests.test_pipelines import start

P = "/p/retail-risk"


def offered(person, path: str, search: str = "") -> tuple[str, str]:
    answer = person.get("/assistant/ideas", params={"path": path, "search": search})
    assert answer.status_code == 200, answer.text
    found = answer.json()
    assert 1 <= len(found["ideas"]) <= ideas.MOST
    return found["title"], " | ".join(found["ideas"])


def test_every_screen_has_its_own():
    assert set(ideas.SCREENS) == set(screens.PATHS)


@pytest.mark.parametrize("name", screens.PATHS)
def test_an_address_can_end_in_a_slash(name):
    """The portal opens it all the same, and the assistant asked "which project?" on a project."""
    address = screens.PATHS[name].replace(":evaluation", "7").replace(":run", "4").replace(":", "")
    known = screens._parts(address)
    assert known["screen"] == name
    assert screens._parts(f"{address}/") == screens._parts(f"{address}//") == known


def test_a_project_is_known_with_a_slash_at_the_end(ada, evaluated):
    assert offered(ada, f"{P}/") == offered(ada, P)


def test_someone_new_is_told_how_to_start(ada):
    title, found = offered(ada, "/")
    assert "Where do we start" in title
    assert "How do I create my first project?" in found


def test_a_project_without_evaluations_never_speaks_of_a_kpi(ada, project):
    title, found = offered(ada, P)
    assert "has no models yet" in title and "How do I register the first model?" in found
    for method, body in [
        ("models", {"key": "churn", "name": "Churn", "model_type": "binary"}),
    ]:
        assert ada.post(f"/projects/{project}/{method}", json=body).status_code == 201
    for path, search in [(P, ""), (P, "?tab=evaluations"), (f"{P}/models/churn", "")]:
        _, found = offered(ada, path, search)
        assert "KS" not in found and "best" not in found and "Compare" not in found
        assert "Churn" in found


def test_a_project_with_evaluations(ada, evaluated):
    _, found = offered(ada, P)
    assert "Which version of Card default is the best by KS?" in found
    assert "Compare versions 2 and 3 of Card default" in found
    _, found = offered(ada, P, "?tab=evaluations")
    assert "Print the evaluation August 2026" in found


def test_the_kpi_is_one_that_the_evaluation_has(ada, evaluated):
    with db.new_session() as session:  # a model of another kind, where KS means nothing
        for one in session.scalars(select(Evaluation)):
            kpis = [k for k in one.report["kpis"] if k["name"] not in ("ks", "auc")]
            one.report = one.report | {"kpis": kpis}
        session.commit()
        first = next(k for k in kpis if k["name"] != "event_rate")
    _, found = offered(ada, P)
    assert "by KS" not in found and f"by {first['label']}?" in found


def test_versions_on_other_records_are_not_offered_to_compare(ada, evaluated):
    with db.new_session() as session:  # only one version is left on each file
        for number in (evaluated[1], evaluated[2], evaluated[3]):
            session.delete(session.get(Evaluation, number))
        session.commit()
        assert len(session.scalars(select(Evaluation)).all()) == 2
    _, found = offered(ada, f"{P}/models/card-default")
    assert "Compare" not in found and "best" not in found


def test_all_the_evaluations_of_a_year_are_offered(ada, evaluated):
    _, found = offered(ada, f"{P}/models/card-default")
    assert "Compare all the evaluations of 2026 of Card default" in found


def test_an_evaluation_and_a_comparison(ada, evaluated):
    title, found = offered(ada, f"{P}/evaluations/{evaluated[-1]}")
    assert title == "What do you want to know about August 2026?"
    assert "Is it better than version" in found and "Print this evaluation" in found
    ids = ",".join(map(str, evaluated[-2:]))
    title, found = offered(ada, f"{P}/compare", f"?ids={ids}")
    assert "Could the difference be luck?" in found
    title, found = offered(ada, f"{P}/compare")
    assert title == "What do you want to compare?"
    assert "Compare versions 2 and 3 of Card default" in found
    # Something that is gone: the project is still the one on the screen.
    assert offered(ada, f"{P}/evaluations/999")[0] == offered(ada, P)[0]


def test_pipelines_speak_of_what_happened(ada, airflow, daily):
    _, found = offered(ada, "/pipelines")
    assert "KS" not in found and "fail" not in found
    assert "What will run next, and when?" in found
    start(ada, daily)
    turn(airflow)
    assert "How is Card default daily going?" in offered(ada, "/pipelines")[1]
    with db.new_session() as session:
        session.execute(update(PipelineRun).values(state="failed"))
        session.commit()
    for path, search in [("/pipelines", ""), (P, "?tab=pipelines")]:
        assert offered(ada, path, search)[1].startswith("Why did Card default daily fail?")
    page = f"{P}/pipelines/card-default-daily"
    assert "Why did run 1 of Card default daily fail?" in offered(ada, page, "?run=1")[1]


def test_each_screen_of_the_bar_is_different(ada, airflow, daily):
    all_of_them = [set(offered(ada, path)[1].split(" | ")) for path in ("/", *BAR)]
    for i, one in enumerate(all_of_them):
        for other in all_of_them[i + 1 :]:
            assert not one & other


BAR = ("/pipelines", "/schedules", "/engine")


def test_a_change_is_offered_only_on_what_they_created(ada, airflow, daily):
    page = f"{P}/pipelines/card-default-daily/control"
    assert "Run Card default daily now" in offered(ada, page)[1]
    with db.new_session() as session:
        session.execute(update(Pipeline).values(created_by="someone"))
        session.commit()
    _, found = offered(ada, page)
    assert not any(word in found for word in ("now", "Change", "Pause", "Turn on", "Stop"))


def test_training_runs_only_when_there_are_some(ada, evaluated):
    page = f"{P}/models/card-default/runs"
    assert "best" not in offered(ada, page)[1]
    with db.new_session() as session:
        for version in session.scalars(select(ModelVersion)):
            version.training_run = f"run-{version.version}"
        session.commit()
    assert "Which settings changed between versions 2 and 3?" in offered(ada, page)[1]


@pytest.mark.parametrize("path", [P, f"{P}/compare", f"{P}/evaluations/1", "/nowhere"])
def test_nothing_is_said_of_a_project_they_are_not_in(ada, grace, evaluated, path):
    title, found = offered(grace, path)
    assert "Where do we start" in title
    assert "Card default" not in found and "Retail" not in title + found


@pytest.mark.parametrize("tab", ["map", "people", "activity"])
def test_the_other_tabs(ada, evaluated, tab):
    assert "KS" not in offered(ada, P, f"?tab={tab}")[1]


def test_the_ai_is_not_used(ada, model, evaluated):
    offered(ada, P)
    assert model.talks == []
    with db.new_session() as session:
        assert session.scalar(select(Account).where(Account.email == "ada@bank.com"))


def test_what_was_shared_with_me(ada, grace, evaluated):
    title, found = offered(grace, "/shared")
    assert "Nothing was shared" in title and "How do I share a report?" in found
    shared = ada.post("/projects/retail-risk/shares", json={"kind": "project"}).json()
    path = f"/projects/retail-risk/shares/{shared['number']}/people"
    assert ada.post(path, json={"email": grace.email}).status_code == 200
    _, found = offered(grace, "/shared")
    assert "What is new here?" in found


def test_the_screens_where_models_are_made(ada, evaluated):
    page = f"{P}/models/card-default"
    title, found = offered(ada, f"{P}/system")
    assert "Retail risk" in title and "step by step" in found
    assert "in production" not in found  # nothing is
    title, found = offered(ada, f"{page}/editor")
    assert "the files of Card default" in title and "first files" in found
    title, found = offered(ada, f"{page}/vscode")
    assert "the files of Card default" in title and "How do I train from VS Code?" in found
    _, found = offered(ada, f"{page}/production")
    assert "What happens when a version goes to production?" in found
    stage = "/projects/retail-risk/models/card-default/versions/3/stage"
    assert ada.put(stage, json={"stage": "production"}).status_code == 200
    _, found = offered(ada, f"{page}/production")
    assert "Is version 3, in production, still working well?" in found
    assert "scored for the last time" not in found
    assert "How do I add my first table?" in offered(ada, f"{P}/data-and-features")[1]

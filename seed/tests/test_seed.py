from datetime import date

import pytest
import xgboost as xgb
from fastapi.testclient import TestClient
from nexus_api import audit, config, db, storage
from nexus_api.db import Base
from nexus_api.models import (
    Account,
    AuditRecord,
    Evaluation,
    Model,
    ModelVersion,
    Project,
    Share,
    SharePerson,
)
from sqlalchemy import func, select

from nexus_seed import seed
from nexus_seed.customers import FEATURES, customers
from nexus_seed.story import COMPARISONS, PLANS, PROJECT, Story

PASSWORD = "sample people only"
TODAY = date(2026, 12, 24)


def quiet(_text):
    pass


@pytest.fixture(scope="module")
def nexus(tmp_path_factory):
    """An empty local Nexus where one real person already has an account, then the seed."""
    folder = tmp_path_factory.mktemp("nexus")
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("NEXUS_DATABASE_URL", f"sqlite:///{folder}/nexus.db")
        patch.setenv("NEXUS_ENVIRONMENT", "local")
        patch.setenv("NEXUS_STORAGE_URL", f"file://{folder}/data")
        patch.setenv("NEXUS_PASSWORD_ITERATIONS", "1000")
        patch.setenv("NEXUS_RUN_EVALUATIONS_INLINE", "true")
        patch.setenv("NEXUS_EMAIL_DOMAINS", "bank.com")
        for cached in (config.get_settings, db.get_engine, db._session_factory):
            cached.cache_clear()
        Base.metadata.create_all(db.get_engine())
        client = TestClient(seed.app)
        body = {"email": "ada@bank.com", "password": "correct horse"}
        client.post("/api/accounts/sign-up", json=body).raise_for_status()
        with db.new_session() as session:
            seed.confirm_place(session, "local")
            seed.seed(session, password=PASSWORD, as_of=TODAY, say=quiet)
            yield session
        db.get_engine().dispose()


def person(user, password):
    return seed.Person(TestClient(seed.app), user, password)


def test_a_person_with_an_account_sees_the_whole_project(nexus):
    ada = person("ada@bank.com", "correct horse")
    [project] = ada.call("GET", "/projects")
    assert (project["key"], project["role"], project["is_sample"]) == (PROJECT, "owner", True)

    [model] = ada.call("GET", f"/projects/{PROJECT}/models")
    stages = {v["version"]: v["stage"] for v in model["versions"]}
    assert stages == {1: "retired", 2: "production", 3: "development"}
    assert all("XGBoost" in v["notes"] for v in model["versions"])

    evaluations = ada.call("GET", f"/projects/{PROJECT}/evaluations")
    assert len(evaluations) == 14
    assert {e["status"] for e in evaluations} == {"succeeded"}


def test_dates_are_in_the_past_and_in_order(nexus):
    lines = nexus.scalars(
        select(AuditRecord)
        .where(AuditRecord.user_name.like("%@nexus.example"), AuditRecord.action != "member.set")
        .order_by(AuditRecord.id)
    ).all()
    times = [line.at for line in lines]
    assert times == sorted(times)
    assert times[0].date() < date(2025, 7, 1)


def test_the_newer_version_is_better_and_one_state_is_weak(nexus):
    raul = person(seed.VIEWER, PASSWORD)
    places = raul.call("GET", f"/projects/{PROJECT}/models/card-default/places")
    last = [e for e in places["evaluations"] if e["data_from"] == "2026-08-01"]
    production, newer = last
    assert newer["kpis"]["auc"] > production["kpis"]["auc"] > 0.75

    shown = {r["code"]: r["kpis"]["ks"] for r in production["regions"] if not r["few"]}
    assert len(production["regions"]) == 32
    assert min(shown, key=shown.get) == "27"


def test_seeding_twice_changes_nothing(nexus):
    def count():
        return [
            nexus.scalar(select(func.count()).select_from(table))
            for table in (Project, Account, Evaluation, AuditRecord, Share, SharePerson)
        ]

    before = count()
    said = []
    seed.seed(nexus, password=PASSWORD, say=said.append)
    assert count() == before
    assert said == ["The project 'Credit card default' is already there."]


def test_only_local_and_dev_get_sample_data(nexus):
    with pytest.raises(seed.Refused):
        seed.confirm_place(nexus, "production")
    with pytest.raises(seed.Refused):
        seed.confirm_place(nexus, "dev")


def test_nothing_uses_customers_whose_outcome_is_not_known_yet():
    story = Story(TODAY)
    assert str(story.last) == "August 2026"
    assert str(Story(date(2026, 12, 30)).last) == "September 2026"


def test_the_saved_model_gives_the_same_scores(tmp_path):
    story = Story(TODAY)
    trained = story.trained(PLANS[2])
    trained.booster.save_model(tmp_path / "model.json")
    people = customers(date(2026, 8, 1), date(2026, 8, 31), 100, story.steady_until)
    opened = xgb.Booster(model_file=tmp_path / "model.json")
    again = opened.predict(xgb.DMatrix(people[FEATURES]))
    assert again == pytest.approx(trained.score(people).to_numpy(), abs=1e-5)


def test_the_project_has_a_map_of_each_kind_that_a_viewer_can_open(nexus):
    raul = person(seed.VIEWER, PASSWORD)
    tools = raul.call("GET", f"/projects/{PROJECT}/tools")
    assert [t["kind"] for t in tools] == ["country_map", "street_map", "area_map", "column_map"]
    places = raul.call("GET", f"/projects/{PROJECT}/models/card-default/places")
    last = places["evaluations"][-1]
    assert last["has_positions"]

    areas = raul.call(
        "GET", f"/projects/{PROJECT}/tools/{tools[2]['id']}/areas?evaluation={last['id']}"
    )
    regions = [a["numbers"] for a in areas]
    assert all(n and not n["few"] for n in regions)
    assert sum(n["rows"] for n in regions[:4]) == last["rows"]  # the four regions are the country
    towns = f"/projects/{PROJECT}/evaluations/{last['id']}/municipalities?state=27"
    assert raul.call("GET", towns)[0]["code"] == "27004"  # Centro, where Villahermosa is


def test_saved_comparisons_are_there_and_stay_removed_when_removed(nexus):
    lucia = person("lucia@nexus.example", PASSWORD)
    saved = lucia.call("GET", f"/projects/{PROJECT}/comparisons")
    assert [c["name"] for c in saved] == [c["name"] for c in COMPARISONS]
    [older, newer] = saved[0]["settings"]["evaluations"]
    found = {e["id"]: e for e in lucia.call("GET", f"/projects/{PROJECT}/evaluations")}
    assert (found[older]["version"], found[newer]["version"]) == (2, 3)
    assert found[older]["filename"] == found[newer]["filename"]
    assert saved[0]["settings"]["baseline"] == older

    assert seed.add_comparisons(nexus, PASSWORD) == []


def test_a_report_a_comparison_and_a_map_are_shared_once_with_each_person(nexus):
    for one in (person("ada@bank.com", "correct horse"), person(seed.VIEWER, PASSWORD)):
        found = one.call("GET", "/shares")
        assert [share["kind"] for share in found] == ["evaluation", "comparison", "map"]
        assert {share["shared_by"] for share in found} == {seed.OWNER}
        for share in found:
            opened = one.client.get("/api/shared", headers={"X-Nexus-Link": share["key"]})
            assert opened.status_code == 401  # only for the people on the list
    # What a person took away does not come back.
    lucia, here = person(seed.OWNER, PASSWORD), f"/projects/{PROJECT}/shares"
    project, seeded = seed.find(nexus)
    number = lucia.call("GET", here)["shares"][0]["number"]
    lucia.call("DELETE", f"{here}/{number}/people/{seed.VIEWER}")
    seeded.last_audit_id = seed.last_line(nexus, project)
    nexus.commit()
    assert seed.add_shares(nexus, None, PASSWORD) == []
    assert len(person(seed.VIEWER, PASSWORD).call("GET", "/shares")) == 2


def test_versions_that_the_running_nexus_found_first_in_mlflow_do_not_stop_the_seed(nexus):
    model = nexus.scalar(select(Model).join(Project).where(Project.key == PROJECT))
    before = sorted(version.version for version in model.versions)
    runs = {plan.version: f"run-{plan.version}" for plan in PLANS}
    for number, name in ((90, "run-1"), (91, "run-2"), (92, "trained-by-a-person")):
        found = ModelVersion(version=number, training_run=name, created_by=seed.MLFLOW)
        model.versions.append(found)
    nexus.commit()
    seed.link_runs(nexus, runs)
    nexus.refresh(model)
    linked = {version.version: version.training_run for version in model.versions}
    assert linked == runs | {92: "trained-by-a-person"}
    model.versions.remove(next(one for one in model.versions if one.version == 92))
    nexus.commit()
    assert sorted(version.version for version in model.versions) == before


def test_looking_at_records_does_not_count_as_working_in_the_project(nexus):
    project, seeded = seed.find(nexus)
    ada = person("ada@bank.com", "correct horse")
    last = ada.call("GET", f"/projects/{PROJECT}/evaluations")[0]["id"]
    view = "west=-93.1&south=17.8&east=-92.8&north=18.1"
    found = ada.call("GET", f"/projects/{PROJECT}/evaluations/{last}/records?{view}")
    assert found["records"]
    assert not seed.used_by_people(nexus, project, seeded)


def test_opening_the_editor_does_not_count_as_working_in_the_project(nexus):
    """The page opens VS Code by itself, so it is only looking."""
    project, seeded = seed.find(nexus)
    audit.record(nexus, "ada@bank.com", "code.vscode-opened", project=project)
    nexus.commit()
    assert not seed.used_by_people(nexus, project, seeded)


def test_a_project_where_someone_worked_is_kept_and_an_untouched_one_can_go(nexus):
    """Last, because it takes the project away."""
    changed = {"description": "Changed by Ada"}
    person("ada@bank.com", "correct horse").call("PATCH", f"/projects/{PROJECT}", json=changed)
    with pytest.raises(seed.Refused):
        seed.remove(nexus)

    project, seeded = seed.find(nexus)
    seeded.last_audit_id = seed.last_line(nexus, project)
    nexus.commit()
    assert seed.remove(nexus)
    assert seed.find(nexus) == (None, None)
    for table in (Evaluation, Share, SharePerson):
        assert nexus.scalar(select(func.count()).select_from(table)) == 0
    assert not (storage.folder() / PROJECT).exists()
    assert not seed.remove(nexus)

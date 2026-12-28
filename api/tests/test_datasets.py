"""The medallion through the API: a file is uploaded, and the rest happens without anybody."""

import io
import shutil
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from nexus_blocks import files, lake
from sqlalchemy import select

from nexus_api import db, storage
from nexus_api.clock import now
from nexus_api.config import get_settings
from nexus_api.models import AuditRecord, DatasetVersion, PipelineRun
from nexus_api.pipelines import calendar, datasets, engine
from tests.conftest import turn
from tests.test_assistant_tools import use
from tests.test_pipelines import fields_of
from tests.working_engine import WorkingEngine

P = "/projects/retail-risk"
DATA = f"{P}/datasets"
MONTHS = [f"2026-{month:02d}-28" for month in range(1, 9)]


@pytest.fixture
def working(monkeypatch):
    fake = WorkingEngine()
    monkeypatch.setattr(engine, "_connect", lambda: fake)
    monkeypatch.setenv("NEXUS_ORGANIZATION", "acme")
    monkeypatch.setenv("NEXUS_ID_KEY", "k" * 48)
    return fake


@pytest.fixture
def bank(client, working, ada, project):
    """A project with two tables that a model can use, still without files."""
    make(ada, "Card accounts", ["use:number", "late:whole"])
    make(ada, "Bureau", ["score:whole"], known_after=5)
    turn(working)
    return ada


def make(person, name, columns, **more) -> str:
    columns = ["customer:id", "day:day", *columns]
    found = [dict(zip(("name", "kind"), c.split(":"), strict=True)) for c in columns]
    rules = {"columns": found, "key": ["customer", "day"], "day": "day"} | more
    answer = person.post(DATA, json={"name": name, "rules": rules})
    assert answer.status_code == 201, answer.text
    return answer.json()["key"]


def rows(columns: dict[str, str], customers=300, months=MONTHS, seed=1) -> pd.DataFrame:
    r = np.random.default_rng(seed)
    frame = pd.DataFrame(
        {
            "customer": np.tile([f"{n:06d}" for n in range(customers)], len(months)),
            "day": np.repeat(months, customers),
        }
    )
    for name in columns:
        frame[name] = r.integers(0, 9, len(frame))
    return frame


ACCOUNTS, BUREAU = ("use", "late"), ("score",)


def send(person, table, frame, name="file.csv"):
    content = frame if isinstance(frame, bytes) else frame.to_csv(index=False).encode()
    return person.post(f"{DATA}/{table}/versions", files={"file": (name, io.BytesIO(content))})


def sent(person, table, frame, **more) -> dict:
    answer = send(person, table, frame, **more)
    assert answer.status_code == 201, answer.text
    return answer.json()


def see(person, table) -> dict:
    return person.get(f"{DATA}/{table}").json()


def shared(person, **more) -> dict:
    about = {"name": "Card features", "base": "card-accounts", "tables": [{"table": "bureau"}]}
    answer = person.post(f"{P}/shared-tables", json=about | more)
    assert answer.status_code == 201, answer.text
    return answer.json()


def everything(working) -> None:
    turn(working, 10, 2)


def runs() -> list[tuple[str, str, str]]:
    with db.new_session() as session:
        found = session.scalars(select(PipelineRun).order_by(PipelineRun.id)).all()
        return [(run.pipeline.key, run.trigger, run.state) for run in found]


# From a file to gold ---------------------------------------------------------------


def test_a_file_goes_from_bronze_to_gold_without_anybody(bank, working):
    shared(bank)
    assert runs() == []  # there is nothing to join yet
    assert see(bank, "card-features")["state"] == "empty"
    arrived = sent(bank, "card-accounts", rows(ACCOUNTS), name="cuentas.csv")
    assert arrived["state"] == "moving"
    everything(working)
    accounts = see(bank, "card-accounts")
    assert accounts["state"] == "ready"
    assert {k: v["number"] for k, v in accounts["levels"].items()} == {"bronze": 1, "silver": 1}
    assert [run[0] for run in runs()] == ["clean-new-files"]  # the bureau has nothing yet
    sent(bank, "bureau", rows(BUREAU))
    everything(working)
    features = see(bank, "card-features")
    assert features["state"] == "ready" and features["rows"] == 2400
    assert runs()[-1] == ("make-card-features", "data", "succeeded")
    (gold,) = features["versions"]
    assert [(s["key"], s["layer"], s["number"]) for s in gold["sources"]] == [
        ("card-accounts", "silver", 1),
        ("bureau", "silver", 1),
    ]
    assert gold["address"] == "acme-nexus-local-gold/retail-risk/card-features/version=v0001"
    assert gold["created_by"] == "ada@bank.com"
    with db.new_session() as session:  # the chain can be followed back to the file
        run = session.scalars(select(PipelineRun).order_by(PipelineRun.id.desc())).first()
        assert run.started_by_run.pipeline.key == "clean-new-files"
        assert "because Bureau changed" in run.actions[0]["text"]
        file = session.scalar(select(DatasetVersion).where(DatasetVersion.layer == "bronze"))
        assert file.detail["filename"] == "cuentas.csv"


def test_new_data_makes_a_new_version_of_gold_and_the_old_one_stays(bank, working):
    shared(bank)
    sent(bank, "card-accounts", rows(ACCOUNTS))
    sent(bank, "bureau", rows(BUREAU))
    everything(working)
    first = see(bank, "card-features")["versions"][0]
    sent(bank, "bureau", rows(BUREAU, seed=5))
    everything(working)
    found = see(bank, "card-features")["versions"]
    assert [v["number"] for v in found] == [2, 1]
    assert [v["is_current"] for v in found] == [True, False]
    assert found[0]["sources"][1]["number"] == 2 and found[1] == first | {"is_current": False}


def test_a_table_of_gold_made_after_its_data_starts_at_once(bank, working):
    sent(bank, "card-accounts", rows(ACCOUNTS))
    sent(bank, "bureau", rows(BUREAU))
    everything(working)
    assert shared(bank)["state"] == "moving"
    everything(working)
    assert see(bank, "card-features")["state"] == "ready"


def test_a_training_set_has_three_parts_and_says_so(bank, working):
    model = {"key": "card-default", "name": "Card default", "model_type": "binary"}
    bank.post(f"{P}/models", json=model)
    make(bank, "Outcomes", ["defaulted:yes_no"], outcome="defaulted", known_after=90)
    shared(bank)
    accounts = rows(ACCOUNTS, 1500)
    outcomes = accounts[accounts["day"] <= "2026-05-28"][["customer", "day"]]
    outcomes = outcomes.assign(defaulted=(accounts["use"] > 6).astype(int))
    asked = {"model": "card-default", "features": "card-features", "outcomes": "outcomes"}
    too_soon = bank.post(f"{P}/training-sets", json=asked)
    assert too_soon.status_code == 409 and too_soon.json()["detail"]["error"] == "no-data"
    assert len(bank.get(DATA).json()["tables"]) == 4  # and nothing of it stayed
    for table, frame in (
        ("card-accounts", accounts),
        ("bureau", rows(BUREAU, 1500)),
        ("outcomes", outcomes),
    ):
        sent(bank, table, frame)
    everything(working)
    made = bank.post(f"{P}/training-sets", json=asked)
    assert made.status_code == 201, made.text
    everything(working)
    found = see(bank, "training-card-default")
    assert found["state"] == "ready", found["problem"]
    (version,) = found["versions"]
    assert "acme-nexus-local-ml/training-sets/retail-risk/card-default/" in version["address"]
    assert set(version["detail"]["parts"]) == {"train", "validation", "test"}
    assert version["detail"]["gap"] == 90
    assert version["rows"] == sum(p["rows"] for p in version["detail"]["parts"].values())
    look = f"{DATA}/training-card-default/versions/1/records"
    test = bank.get(look, params={"layer": "training", "split": "test"}).json()
    assert test["total"] == version["detail"]["parts"]["test"]["rows"]
    # Asking again with the same data makes no other version; with other settings, it does.
    bank.post(f"{P}/training-sets", json=asked)
    everything(working)
    assert len(see(bank, "training-card-default")["versions"]) == 1
    bank.post(f"{P}/training-sets", json=asked | {"validation_share": 30})
    everything(working)
    assert len(see(bank, "training-card-default")["versions"]) == 2


# What must not happen ---------------------------------------------------------------


def test_the_same_file_twice_is_one_version(bank, working):
    frame = rows(ACCOUNTS)
    sent(bank, "card-accounts", frame)
    for _ in range(2):  # while it is being cleaned, and after
        answer = send(bank, "card-accounts", frame, name="other name.csv")
        assert answer.status_code == 409
        assert answer.json()["detail"]["message"] == "This file is already here: it is version 1."
        everything(working)
    assert len(see(bank, "card-accounts")["versions"]) == 2  # bronze and silver of version 1
    assert len(runs()) == 1


def test_a_bad_file_goes_to_quarantine_and_the_last_good_version_stays(bank, working):
    shared(bank)
    sent(bank, "bureau", rows(BUREAU))
    sent(bank, "card-accounts", rows(ACCOUNTS))
    everything(working)
    before = len(runs())
    bad = rows(ACCOUNTS, seed=3).astype({"use": object})
    bad.iloc[::5, 2] = "?"
    sent(bank, "card-accounts", bad)
    everything(working)
    found = see(bank, "card-accounts")
    assert found["state"] == "stopped" and "(20.0%)" in found["problem"]
    assert found["levels"]["silver"]["number"] == 1 and found["levels"]["bronze"]["bad_rows"] == 480
    assert see(bank, "card-features")["levels"]["gold"]["number"] == 1
    assert len(runs()) == before + 1  # nothing was joined
    look = f"{DATA}/card-accounts/versions/2/records"
    seen = bank.get(look, params={"layer": "quarantine"}).json()
    assert seen["columns"][:3] == ["_row", "_reasons", "customer"]
    assert seen["rows"][1][:3] == [6, "use: not a number", "hidden"] and seen["total"] == 480
    assert bank.get(look, params={"layer": "silver"}).status_code == 404
    # The same file can come again, because it never became clean.
    assert send(bank, "card-accounts", bad).status_code == 201


def test_new_rules_are_for_new_files_and_an_old_file_can_ask_for_them(bank, working):
    frame = rows(ACCOUNTS)
    sent(bank, "card-accounts", frame)
    everything(working)
    rules = see(bank, "card-accounts")["rules"]
    rules["columns"][3]["most"] = 7
    rules["most_bad"] = 30
    changed = bank.put(f"{DATA}/card-accounts/rules", json=rules).json()
    assert changed["rules"]["most_bad"] == 30
    assert [v["same_rules"] for v in changed["versions"] if v["layer"] == "bronze"] == [False]
    assert bank.post(f"{DATA}/card-accounts/versions/1/again").status_code == 201
    everything(working)
    found = {(v["layer"], v["number"]): v for v in see(bank, "card-accounts")["versions"]}
    assert set(found) == {("bronze", 1), ("silver", 1), ("bronze", 2), ("silver", 2)}
    assert found["bronze", 1]["fingerprint"] == found["bronze", 2]["fingerprint"]
    assert found["silver", 2]["rows"] < found["silver", 1]["rows"] == 2400


@pytest.mark.parametrize(
    ("content", "name", "error"),
    [
        (b"", "a.csv", "unreadable-file"),
        (b"\x00\x01", "a.csv", "unreadable-file"),
        (b"a,b\n1,2\n", "a.xlsx", "unreadable-file"),
        (b"PAR1", "a.parquet", "unreadable-file"),
    ],
)
def test_a_file_that_does_not_open_is_refused(bank, content, name, error):
    answer = send(bank, "card-accounts", content, name=name)
    assert (answer.status_code, answer.json()["detail"]["error"]) == (422, error)
    looked = bank.post(f"{DATA}/look", files={"file": (name, io.BytesIO(content))})
    assert looked.status_code == 422
    assert see(bank, "card-accounts")["versions"] == [] and runs() == []


def test_a_file_that_is_too_large_is_refused(bank, monkeypatch):
    from nexus_api.config import get_settings

    monkeypatch.setattr(get_settings(), "max_upload_mb", 0)
    answer = send(bank, "card-accounts", rows(ACCOUNTS))
    assert answer.status_code == 413


def test_the_columns_of_a_file_are_understood_before_making_its_table(bank):
    frame = rows(ACCOUNTS).assign(nombre="Ana")
    content = {"file": ("a.csv", io.BytesIO(frame.to_csv(index=False).encode()))}
    idea = bank.post(f"{DATA}/look", files=content).json()
    assert idea["key"] == ["customer", "day"]
    assert [c["kind"] for c in idea["columns"]] == ["id", "day", "whole", "whole", "personal"]
    assert not list(storage.folder().rglob("*bronze*"))


def test_rules_that_make_no_sense_say_why(bank):
    rules = {"columns": [{"name": "date", "kind": "day"}], "key": ["date"]}
    answer = bank.post(DATA, json={"name": "Other", "rules": rules})
    assert answer.status_code == 422
    assert answer.json()["detail"]["message"].startswith("A column cannot be called date")
    for name, status in (("Card accounts", 409), ("???", 422), ("Card predictions", 422)):
        rules = see(bank, "bureau")["rules"]
        assert bank.post(DATA, json={"name": name, "rules": rules}).status_code == status, name


def test_a_table_with_the_answer_cannot_be_a_feature(bank):
    make(bank, "Outcomes", ["defaulted:yes_no"], outcome="defaulted")
    about = {"name": "X", "base": "card-accounts", "tables": [{"table": "outcomes"}]}
    answer = bank.post(f"{P}/shared-tables", json=about)
    assert answer.status_code == 422 and "future" in answer.json()["detail"]["message"]


# Nexus starts the next one ---------------------------------------------------------------


def test_many_files_at_once_do_not_make_as_many_versions_of_gold(bank, working):
    shared(bank)
    sent(bank, "bureau", rows(BUREAU))
    for seed in range(6):
        sent(bank, "card-accounts", rows(ACCOUNTS, seed=seed))
    everything(working)
    everything(working)
    joined = [run for run in runs() if run[0] == "make-card-features"]
    assert 1 <= len(joined) <= 3
    newest = see(bank, "card-features")["versions"][0]
    assert newest["is_current"] and newest["sources"][0]["number"] == 6


def test_a_paused_pipeline_waits_and_then_reads_the_newest(bank, working):
    shared(bank)
    turn(working)
    sent(bank, "bureau", rows(BUREAU))
    bank.put(f"{P}/pipelines/make-card-features/wanted", json={"wanted": "paused"})
    for seed in range(3):
        sent(bank, "card-accounts", rows(ACCOUNTS, seed=seed))
        everything(working)
    assert [run[2] for run in runs() if run[0] == "make-card-features"] == ["requested"]
    assert see(bank, "card-features")["state"] == "paused"
    bank.put(f"{P}/pipelines/make-card-features/wanted", json={"wanted": "on"})
    everything(working)
    (version,) = see(bank, "card-features")["versions"]
    assert version["sources"][0]["number"] == 3


def test_everything_waits_while_the_engine_is_away(bank, working):
    shared(bank)
    working.is_down = True
    sent(bank, "bureau", rows(BUREAU))
    sent(bank, "card-accounts", rows(ACCOUNTS))
    turn(working, 3)
    assert {run[2] for run in runs()} == {"requested"}
    working.is_down = False
    everything(working)
    assert see(bank, "card-features")["state"] == "ready"


def test_repeating_a_run_neither_repeats_versions_nor_starts_others(bank, working):
    shared(bank)
    sent(bank, "bureau", rows(BUREAU))
    sent(bank, "card-accounts", rows(ACCOUNTS))
    everything(working)
    before = runs()
    again = bank.post(f"{P}/pipelines/clean-new-files/runs/1/again", json={})
    assert again.status_code == 200, again.text
    everything(working)
    assert runs() == before
    assert len(see(bank, "bureau")["versions"]) == 2


def test_an_old_run_repeated_never_becomes_the_current_gold(bank, working):
    shared(bank)
    sent(bank, "bureau", rows(BUREAU))
    sent(bank, "card-accounts", rows(ACCOUNTS))
    turn(working, 6, 1)
    key = lake.table_folder("gold", "retail-risk", "card-features")
    run = next(r for r in reversed(_all_runs()) if r.pipeline.key == "make-card-features")
    # Its version was lost, as if the block had died; later data came and was joined.
    with db.new_session() as session:
        for one in session.scalars(select(DatasetVersion).where(DatasetVersion.layer == "gold")):
            session.delete(one)
        session.commit()
    shutil.rmtree(files.root() / key)
    sent(bank, "card-accounts", rows(ACCOUNTS, seed=9))
    everything(working)
    path = f"{P}/pipelines/make-card-features/runs/{run.number}/again"
    assert bank.post(path, json={}).status_code == 200
    everything(working)
    found = see(bank, "card-features")["versions"]
    assert [(v["number"], v["sources"][0]["number"], v["is_current"]) for v in found] == [
        (2, 1, False),
        (1, 2, True),
    ]


def _all_runs():
    with db.new_session() as session:
        found = session.scalars(select(PipelineRun).order_by(PipelineRun.id)).all()
        for run in found:
            run.pipeline.key  # noqa: B018 - loaded before the session ends
        return found


def test_people_cannot_start_what_follows_its_data(bank, working):
    # The day of the bank: in UTC, where the tests run in AWS, it can already be tomorrow.
    today = str(calendar.day_of(now(), get_settings().timezone))
    turn(working)
    cleaning = f"{P}/pipelines/clean-new-files"
    assert bank.post(f"{cleaning}/runs", json={"as_of": today}).status_code == 409
    days = {"first": today, "last": today, "which": "all"}
    assert bank.post(f"{cleaning}/past-days", json=days).status_code == 409
    body = {"schedule": "0 9 * * *", "finish_by": None}
    assert bank.put(f"{cleaning}/schedule", json=body).status_code == 409
    shared(bank)
    joining = f"{P}/pipelines/make-card-features"
    answer = bank.post(f"{joining}/runs", json={"as_of": today})
    assert answer.status_code == 409 and answer.json()["detail"]["error"] == "no-data"


def test_an_error_of_the_database_does_not_lose_what_a_run_made(bank, working, monkeypatch):
    from sqlalchemy.exc import OperationalError

    real, failed = datasets.collect, []

    def fails_once(session, run):
        if not failed:
            failed.append(run.id)
            raise OperationalError("select", {}, Exception("deadlock detected"))
        return real(session, run)

    monkeypatch.setattr(datasets, "collect", fails_once)
    sent(bank, "bureau", rows(BUREAU))
    with pytest.raises(OperationalError):
        everything(working)
    everything(working)
    assert see(bank, "bureau")["state"] == "ready"


# The assistant ---------------------------------------------------------------


def test_the_assistant_reads_counts_and_never_records(bank, working, model):
    shared(bank)
    sent(bank, "card-accounts", rows(ACCOUNTS))
    bad = rows(BUREAU).astype({"score": object})
    bad.iloc[::5, 2] = "secret 5512345678"
    sent(bank, "bureau", bad, name="5512345678.csv")
    everything(working)
    found, _ = use(bank, model, "read_data", project="retail-risk")
    states = {one["table"]: one["state"] for one in found["tables"]}
    assert states["card-accounts"].startswith("its newest version is good")
    assert states["bureau"].startswith("the last attempt stopped")
    one, _ = use(bank, model, "read_table", project="retail-risk", table="bureau")
    assert one["last_versions"][0]["bad_rows"] == {
        "rows": 480,
        "of": 2400,
        "percent": 20.0,
        "why": [{"reason": "score: not a whole number", "rows": 480}],
    }
    assert "5512345678" not in str(found) + str(one) and "secret" not in str(one)


def test_the_assistant_does_not_read_the_data_of_others(bank, grace, model):
    said, _ = use(grace, model, "read_data", project="retail-risk")
    assert isinstance(said, str) and "Bureau" not in said


def test_the_questions_offered_have_an_answer(bank, working):
    def offered(path, search=""):
        answer = bank.get("/assistant/ideas", params={"path": path, "search": search}).json()
        return " | ".join(answer["ideas"])

    here = "/p/retail-risk"
    assert "Which columns" not in offered(f"{here}/data/bureau")
    assert "How do I add a file to Bureau?" in offered(f"{here}/data/bureau")
    shared(bank)
    sent(bank, "card-accounts", rows(ACCOUNTS))
    sent(bank, "bureau", b"customer,day,score\n1,?,?\n")
    everything(working)
    assert offered(here, "?tab=data").startswith("Why did Bureau stop?")
    assert "Which rows of the last file were bad" in offered(f"{here}/data/bureau")
    assert "What uses Card accounts?" in offered(f"{here}/data/card-accounts")


# Who can do what ---------------------------------------------------------------


def test_who_can_see_and_change_the_data(bank, working, grace, project):
    sent(bank, "bureau", rows(BUREAU))
    everything(working)
    assert grace.get(DATA).status_code == 403
    bank.put(f"{P}/members", json={"email": grace.email, "role": "viewer"})
    assert grace.get(DATA).status_code == grace.get(f"{DATA}/bureau").status_code == 200
    look = f"{DATA}/bureau/versions/1/records?layer=silver"
    assert grace.get(look).status_code == 403  # single records
    assert send(grace, "bureau", rows(BUREAU, seed=2)).status_code == 403
    assert grace.post(DATA, json={"name": "X", "rules": {}}).status_code == 403
    assert grace.put(f"{DATA}/bureau/rules", json={}).status_code == 403
    seen = bank.get(look).json()
    assert seen["rows"][0][0].startswith("c_") and seen["total"] == 2400
    with db.new_session() as session:
        said = list(session.scalars(select(AuditRecord.action).order_by(AuditRecord.id)))
    assert {"table.created", "table.file-uploaded", "records.opened"} <= set(said)


def test_two_projects_never_see_the_tables_of_each_other(bank, working, client):
    bank.post("/projects", json={"key": "loans", "name": "Loans"})
    sent(bank, "bureau", rows(BUREAU))
    everything(working)
    assert bank.get("/projects/loans/datasets").json()["tables"] == []
    assert bank.get("/projects/loans/datasets/bureau").status_code == 404
    other = {"name": "F", "base": "bureau", "tables": []}
    assert bank.post("/projects/loans/shared-tables", json=other).status_code == 404


def test_nothing_that_people_read_has_the_id_of_a_customer(bank, working):
    sent(bank, "bureau", rows(BUREAU).assign(extra="secret"))
    everything(working)
    said = str(bank.get(DATA).json()) + str(see(bank, "bureau"))
    said += "".join(p.read_text() for p in (storage.folder() / lake.bucket("ml")).rglob("*.json*"))
    assert "000123" not in said and "secret" not in said


def test_the_portal_gets_exactly_the_fields_it_was_promised(bank, working):
    """types.ts is the contract with the screens."""
    sent(bank, "bureau", rows(BUREAU))
    everything(working)
    types = Path(__file__).parents[2] / "portal/src/data/types.ts"
    listed, one = bank.get(DATA).json(), see(bank, "bureau")
    assert set(listed) == fields_of(types, "Tables")
    assert set(listed["tables"][0]) == fields_of(types, "Table")
    assert set(one) == fields_of(types, "TableDetail")
    assert set(one["versions"][0]) == fields_of(types, "TableVersion")
    assert set(one["rules"]) == fields_of(types, "Rules")
    assert set(one["rules"]["columns"][0]) == fields_of(types, "ColumnRule")


def test_each_pipeline_says_what_starts_it(bank, working, model):
    shared(bank)
    turn(working)
    found = {one["key"]: one for one in bank.get("/pipelines").json()["pipelines"]}
    said = {key: (one["starts_with"], one["schedule_text"]) for key, one in found.items()}
    assert said == {
        "clean-new-files": ("file", "When a file is uploaded"),
        "make-card-features": ("tables", "When one of its tables changes"),
    }
    asked = {"project": "retail-risk", "pipeline": "clean-new-files"}
    refused, _ = use(bank, model, "propose_start_run", **asked)
    assert "Upload it in Data" in refused
    asked["pipeline"] = "make-card-features"
    refused, _ = use(bank, model, "propose_change_time", **asked, schedule="0 9 * * *")
    assert "follows its data" in refused
    page = "/p/retail-risk/pipelines/clean-new-files/control"
    ideas = bank.get("/assistant/ideas", params={"path": page}).json()["ideas"]
    assert not any("now" in one or "time of" in one for one in ideas)


# Faults that a review found ---------------------------------------------------------------


@pytest.fixture
def ready_to_learn(bank, working):
    """Everything that a training set needs, with the settings to ask for one."""
    model = {"key": "card-default", "name": "Card default", "model_type": "binary"}
    bank.post(f"{P}/models", json=model)
    make(bank, "Outcomes", ["defaulted:yes_no"], outcome="defaulted", known_after=90)
    shared(bank)
    accounts = rows(ACCOUNTS, 1500)
    outcomes = accounts[accounts["day"] <= "2026-05-28"][["customer", "day"]]
    outcomes = outcomes.assign(defaulted=(accounts["use"] > 6).astype(int))
    for table, frame in (("card-accounts", accounts), ("outcomes", outcomes)):
        sent(bank, table, frame)
    sent(bank, "bureau", rows(BUREAU, 1500))
    everything(working)
    return {"model": "card-default", "features": "card-features", "outcomes": "outcomes"}


def test_going_back_to_earlier_settings_uses_their_version_again(bank, working, ready_to_learn):
    for more in ({}, {"validation_share": 30}, {}):
        assert bank.post(f"{P}/training-sets", json=ready_to_learn | more).status_code == 201
        everything(working)
    found = see(bank, "training-card-default")
    assert [(v["number"], v["is_current"]) for v in found["versions"]] == [(2, False), (1, True)]
    assert found["settings"]["validation_share"] == 15 and found["state"] == "ready"


def test_asking_again_while_one_waits_changes_what_waits(bank, working, ready_to_learn):
    make(bank, "Later", ["defaulted:yes_no"], outcome="defaulted", known_after=60)
    accounts = rows(ACCOUNTS, 1500)
    sent(bank, "later", accounts[["customer", "day"]].assign(defaulted=accounts["late"] % 2))
    everything(working)
    bank.post(f"{P}/training-sets", json=ready_to_learn)
    bank.post(f"{P}/training-sets", json=ready_to_learn | {"outcomes": "later"})
    everything(working)
    made = [run for run in runs() if run[0].startswith("training-set")]
    assert made == [("training-set-of-card-default", "data", "succeeded")]
    (version,) = see(bank, "training-card-default")["versions"]
    assert version["sources"][1]["key"] == "later"


def test_a_table_whose_files_only_add_speaks_of_all_of_them(ada, working, project):
    table = make(ada, "Accounts", ["use:number", "late:whole"], adds=True)
    for months in (MONTHS[:6], MONTHS[6:7], MONTHS[7:]):
        sent(ada, table, rows(ACCOUNTS, months=months))
        everything(working)
    found = see(ada, table)
    assert found["rows"] == found["levels"]["silver"]["rows"] == 2400
    assert found["days"] == [MONTHS[0], MONTHS[-1]]
    assert [v["rows"] for v in found["versions"] if v["layer"] == "silver"] == [300, 300, 1800]


def test_an_old_file_never_replaces_a_newer_one_that_has_everything(bank, working):
    for seed in (1, 2):
        sent(bank, "card-accounts", rows(ACCOUNTS, seed=seed))
        everything(working)
    rules = see(bank, "card-accounts")["rules"] | {"most_bad": 30}
    bank.put(f"{DATA}/card-accounts/rules", json=rules)
    answer = bank.post(f"{DATA}/card-accounts/versions/1/again")
    assert (answer.status_code, answer.json()["detail"]["error"]) == (409, "not-newest")
    assert bank.post(f"{DATA}/card-accounts/versions/2/again").status_code == 201


def test_only_what_nexus_wrote_is_shown_beside_the_columns_of_a_bad_row(bank, working):
    frame = rows(ACCOUNTS).astype({"use": object}).assign(_curp="PEPJ800101HDFRRN09")
    frame.iloc[0, 2] = "?"
    sent(bank, "card-accounts", frame)
    everything(working)
    look = f"{DATA}/card-accounts/versions/1/records?layer=quarantine"
    seen = bank.get(look).json()
    assert seen["rows"][0][:2] == [1, "use: not a number"]
    assert "PEPJ" not in str(seen)


def test_a_line_that_is_not_right_is_not_repeated_in_the_answer(bank):
    content = b"customer,day,use,late\n0012345678,2026-01-28,Juan Perez,5512345678,9\n"
    answers = [
        send(bank, "card-accounts", content),
        bank.post(f"{DATA}/look", files={"file": ("a.csv", io.BytesIO(content))}),
    ]
    for answer in answers:
        assert answer.status_code == 422
        assert "Juan" not in answer.text and "5512345678" not in answer.text


def test_the_name_of_a_training_set_is_never_taken_by_a_table(bank):
    rules = see(bank, "bureau")["rules"]
    answer = bank.post(DATA, json={"name": "Training M", "rules": rules})
    assert (answer.status_code, answer.json()["detail"]["error"]) == (422, "bad-name")


def test_a_project_with_two_hyphens_in_its_key_can_have_data(bank, working):
    bank.post("/projects", json={"key": "a--b", "name": "A"})
    rules = see(bank, "bureau")["rules"]
    bank.post("/projects/a--b/datasets", json={"name": "Bureau", "rules": rules})
    content = rows(BUREAU).to_csv(index=False).encode()
    path = "/projects/a--b/datasets/bureau/versions"
    assert bank.post(path, files={"file": ("a.csv", io.BytesIO(content))}).status_code == 201

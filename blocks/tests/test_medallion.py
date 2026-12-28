"""From a file as it arrived to what a model learns from: what is kept, and what stops it."""

import io
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pyarrow as pa
import pytest

from nexus_blocks import bronze, files, lake, reading, tables, templates
from nexus_blocks.definition import problems, run_pipeline
from nexus_blocks.rules import Rules, first_idea

TODAY = date(2026, 12, 27)
KEY = "k" * 48
ABOUT = {"project": "cards", "key": "p", "name": "P", "model": "card-default"}
MONTHS = [date(2026, month, 28) for month in range(1, 9)]


@pytest.fixture(autouse=True)
def place(storage, monkeypatch):
    monkeypatch.setenv("NEXUS_ORGANIZATION", "acme")
    monkeypatch.setenv("NEXUS_ID_KEY", KEY)
    return storage


def rules_of(*columns, **more) -> Rules:
    found = [dict(zip(("name", "kind"), c.split(":"), strict=True)) for c in columns]
    return Rules(**({"columns": found, "key": ["customer", "day"], "day": "day"} | more))


ACCOUNTS = rules_of("customer:id", "day:day", "use:number", "late:whole")
OUTCOMES = rules_of(
    "customer:id", "day:day", "defaulted:yes_no", outcome="defaulted", known_after=90
)


def upload(table, content, rules=ACCOUNTS, number=1, name="file.csv") -> lake.Version:
    if isinstance(content, pd.DataFrame):
        content = content.to_csv(index=False)
    content = content.encode() if isinstance(content, str) else content
    return bronze.keep(
        io.BytesIO(content),
        project="cards",
        table=table,
        number=number,
        filename=name,
        rules=rules,
        arrived=TODAY,
        by="ada@bank.com",
    )


def go(definition, run="r1", **settings):
    """The result of the only block of a pipeline."""
    assert problems(definition) == []
    step = definition["steps"][0]["id"]
    ended = run_pipeline(
        definition,
        pipeline=ABOUT,
        models={},
        dag_id="nexus-d000001",
        run_id=run,
        as_of=TODAY,
        settings={step: settings},
        requested_by="ada@bank.com",
    )
    folder = lake.run_folder("nexus-d000001", run)
    return ended[step], files.read_json(f"{folder}/{step}/try-1/result.json")


def cleaned(table, content, rules=ACCOUNTS, number=1, **more):
    upload(table, content, rules, number, **more)
    code, result = go(templates.cleaning(), run=f"{table}-{number}", table=table, number=number)
    return code, result


def silver(table, number=1) -> pd.DataFrame:
    return pd.read_parquet(lake.open_version("silver", "cards", table, number).file())


def in_quarantine(table, number=1) -> pd.DataFrame:
    folder = lake.open_folder(lake.quarantine_folder("cards", table, number))
    return pd.read_parquet(folder.file())


def month_end(customers=400, seed=1, months=MONTHS, first=0) -> pd.DataFrame:
    r = np.random.default_rng(seed)
    return pd.concat(
        pd.DataFrame(
            {
                "customer": [f"{first + n:06d}" for n in range(customers)],
                "day": day.isoformat(),
                "use": r.random(customers).round(3),
                "late": r.poisson(0.5, customers),
            }
        )
        for day in months
    )


def outcomes_of(accounts: pd.DataFrame, months=MONTHS[:-3]) -> pd.DataFrame:
    seen = accounts[accounts["day"].isin([m.isoformat() for m in months])]
    r = np.random.default_rng(9)
    hit = (r.random(len(seen)) < 0.1 + 0.5 * seen["use"]).astype(int)
    return seen[["customer", "day"]].assign(defaulted=hit)


# Bronze ---------------------------------------------------------------


def test_a_file_is_kept_exactly_as_it_arrived():
    text = "customer;day;use;late\n001;2026-01-28;0.5;0\n"
    made = upload("accounts", text, name="Cuentas de enero.csv")
    assert made.file().name == "Cuentas-de-enero.csv"
    assert made.file().read_bytes() == text.encode()
    kept = made.manifest
    assert (kept["filename"], kept["rows"], kept["made_by"]) == (
        "Cuentas de enero.csv",
        1,
        "ada@bank.com",
    )
    assert kept["files"][0]["sha256"] == lake.sha256(text.encode())


@pytest.mark.parametrize(
    ("content", "reason"),
    [
        (b"", "first line"),
        (b"a,b\n", "no rows"),
        ("a,ciudad\n1,Mérida\n".encode("latin-1"), "UTF-8"),
        (b"a,b\n1,2\n1,2,3\n", "same number of columns"),
        (b"a,A\n1,2\n", "Two columns"),
        (b'a,b\n1,"x\n2,y\n3,z\n', "quote"),
        (b"PK\x03\x04\x00\x00", "UTF-8"),
        (b"a,,c\n1,2,3\n", "no name"),
    ],
)
def test_a_file_that_does_not_open_leaves_nothing(content, reason):
    with pytest.raises(reading.Unreadable, match=reason):
        upload("accounts", content)
    assert lake.versions("bronze", "cards", "accounts") == []


def test_values_are_read_as_they_are_written():
    text = "id,n,x\n00123,9007199254740993,1.50\nNA,,x\n"
    (files.root() / "f.csv").write_text(text)
    rows = [r for p in reading.in_pieces(files.root() / "f.csv") for r in p.to_pylist()]
    assert rows == [
        {"id": "00123", "n": "9007199254740993", "x": "1.50"},
        {"id": "NA", "n": None, "x": "x"},
    ]
    frame = pd.DataFrame(
        {
            "whole": [1.0, None],
            "big": [2**60, 1],
            "day": pd.to_datetime(["2026-01-28", None]),
            "yes": [True, False],
        }
    )
    frame.to_parquet(files.root() / "f.parquet")
    rows = [r for p in reading.in_pieces(files.root() / "f.parquet") for r in p.to_pylist()]
    assert rows[0]["whole"] == "1" and rows[0]["big"] == str(2**60)
    assert rows[0]["day"].startswith("2026-01-28") and rows[1]["day"] is None
    assert [r["yes"] for r in rows] == ["true", "false"]


# The rules ---------------------------------------------------------------


def test_the_first_idea_of_the_rules():
    frame = month_end(50).assign(
        full_name="Ana", contact="ana@example.com", defaulted=[0, 1] * 200, zone="01"
    )
    frame = frame.rename(columns={"customer": "customer_id"})
    path = files.root() / "f.csv"
    frame.to_csv(path, index=False)
    idea = bronze.look(path)
    kinds = {c["name"]: c["kind"] for c in idea["columns"]}
    assert kinds == {
        "customer_id": "id",
        "day": "day",
        "use": "number",
        "late": "whole",
        "full_name": "personal",
        "contact": "personal",
        "defaulted": "yes_no",
        "zone": "text",  # a code: as a number it would lose its zero
    }
    assert (idea["key"], idea["day"], idea["outcome"]) == (
        ["customer_id", "day"],
        "day",
        "defaulted",
    )
    Rules(**idea)


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"key": ["nothing"]}, "no column called nothing"),
        ({"day": "use"}, "not a day"),
        (
            {"columns": [{"name": "version", "kind": "text"}], "key": ["version"]},
            "cannot be called",
        ),
        ({"outcome": "day"}, "yes or no"),
        (
            {"columns": [{"name": "a", "kind": "id"}, {"name": "b", "kind": "id"}], "key": ["a"]},
            "only one",
        ),
    ],
)
def test_rules_that_make_no_sense_are_refused(change, reason):
    with pytest.raises(ValueError, match=reason):
        Rules(**(ACCOUNTS.model_dump() | change))


# Bronze to silver ---------------------------------------------------------------


def test_clean_rows_have_types_and_codes_and_no_personal_data():
    rules = rules_of("customer:id", "day:day", "use:number", "late:whole", "name:personal")
    text = (
        "customer,day,use,late,name,extra\n"
        " 71877 ,2026-01-28,.5,3,Ana,x\n71878,2026-01-28 00:00:00,+1e-1,2.0,Luis,y\n"
    )
    code, result = cleaned("accounts", text, rules)
    assert code == 0
    table = silver("accounts")
    assert list(table.columns) == ["customer", "day", "use", "late"]
    assert table["use"].tolist() == [0.5, 0.1] and table["late"].tolist() == [3, 2]
    assert table["day"].tolist() == [date(2026, 1, 28)] * 2
    assert table["customer"].str.fullmatch("c_[0-9a-f]{24}").all()
    log = (
        files.root() / lake.run_folder("nexus-d000001", "accounts-1") / "clean/try-1/log.jsonl"
    ).read_text()
    assert "left out: extra" in log
    for secret in ("Ana", "Luis", "71877", KEY):
        assert secret not in log and secret not in str(result)
    assert (
        lake.open_version("silver", "cards", "accounts", 1).manifest["sources"][0]["version"] == 1
    )


def test_the_same_customer_has_the_same_code_only_inside_a_project(monkeypatch):
    from nexus_blocks.tables import code_of

    one = code_of(KEY.encode(), "cards", "001")
    assert one == code_of(KEY.encode(), "cards", "001")
    assert (
        len({one, code_of(KEY.encode(), "loans", "001"), code_of(b"x" * 32, "cards", "001")}) == 3
    )
    monkeypatch.setenv("NEXUS_ID_KEY", "short")
    code, result = cleaned("accounts", month_end(5))
    assert code == 10 and "NEXUS_ID_KEY" in result["error"]["message"]


def test_bad_rows_go_to_quarantine_with_every_reason():
    rules = ACCOUNTS.model_copy(update={"most_bad": 80})
    rules.columns[3].least = 0
    text = """customer,day,use,late
001,2026-01-28,0.5,0
002,2026-01-28,"0,5",0
003,2026-02-30,abc,-1
,2026-01-28,0.5,0
005,2026-01-28,0.5,0
005,2026-01-28,0.5,0
006,2026-01-28,0.1,0
006,2026-01-28,0.2,0
1.23E+15,2026-01-28,0.5,0
010,2027-01-28,0.5,0
"""
    code, result = cleaned("accounts", text, rules)
    assert code == 0 and len(silver("accounts")) == 2
    bad = in_quarantine("accounts").set_index("_row")["_reasons"].to_dict()
    assert bad == {
        2: "use: not a number",
        3: "day: not a day like 2026-12-31; use: not a number; late: below 0",
        4: "customer: empty",
        6: "the same row twice",
        7: "another row says something else about the same thing",
        8: "another row says something else about the same thing",
        9: "customer: damaged by a spreadsheet",
        10: "day: a day that had not come yet",
    }
    assert in_quarantine("accounts")["customer"].tolist()[0] == "002"  # as it arrived
    assert result["quarantine"]["rows"] == 8 and result["quarantine"]["share"] == 0.8


def test_too_many_bad_rows_stop_it_and_the_last_good_version_stays():
    assert cleaned("accounts", month_end(100))[0] == 0
    broken = month_end(100, seed=2)
    broken["use"] = broken["use"].astype(object)
    broken.iloc[::10, 2] = "?"
    code, result = cleaned("accounts", broken, number=2)
    assert code == 10 and "(10.0%)" in result["error"]["message"]
    assert result["quarantine"]["rows"] == 80 == len(in_quarantine("accounts", 2))
    assert [v.number for v in lake.versions("silver", "cards", "accounts")] == [1]


def test_one_broken_month_does_not_hide_in_a_long_file():
    months = [date(2024 + n // 12, n % 12 + 1, 28) for n in range(24)]
    table = month_end(200, months=months)
    table["use"] = table["use"].astype(object)
    table.loc[table["day"] == "2025-03-28", "use"] = "?"
    code, result = cleaned("accounts", table)
    assert result["quarantine"]["share"] < 0.05  # the limit of the whole file is not enough
    assert code == 10 and "2025-03-28" in result["error"]["message"]


def test_a_missing_column_stops_it():
    code, result = cleaned("accounts", month_end(10).drop(columns="late"))
    assert code == 10 and "no column called: late" in result["error"]["message"]


def test_cleaning_the_same_version_again_changes_nothing():
    upload("accounts", month_end(50))
    first = go(templates.cleaning(), run="a", table="accounts", number=1)[1]
    again = go(templates.cleaning(), run="b", table="accounts", number=1)[1]
    assert first["outputs"] == again["outputs"]


def test_starting_it_without_a_file_says_what_to_do():
    code, result = go(templates.cleaning())
    assert code == 10 and "Data tab" in result["error"]["message"]


# Silver to gold ---------------------------------------------------------------

BUREAU = rules_of("customer:id", "day:day", "score:whole", "use:number", known_after=5)
FEATURES = templates.joining("card-features", "accounts", [{"table": "bureau"}])
READS = {"accounts": 1, "bureau": 1}


def gold(number=1) -> pd.DataFrame:
    return pd.read_parquet(lake.open_version("gold", "cards", "card-features", number).file())


def test_each_row_gets_only_what_was_known_on_its_day():
    accounts = "customer,day,use,late\n1,2026-03-31,0.1,0\n1,2026-04-30,0.2,0\n2,2026-03-31,0.3,1\n"
    bureau = (
        "customer,day,score,use\n1,2026-02-28,600,1\n1,2026-03-20,610,2\n"
        "1,2026-03-28,620,3\n2,2026-04-01,700,4\n"  # known on 2 April, and on the 6th
    )
    assert cleaned("accounts", accounts)[0] == cleaned("bureau", bureau, BUREAU)[0] == 0
    code, result = go(FEATURES, versions=READS)
    assert code == 0, result["error"]
    table = gold().sort_values(["use", "day"]).reset_index(drop=True)
    assert list(table.columns) == ["customer", "day", "use", "late", "score", "bureau_use"]
    # The row of 28 March was known on 2 April: too late for 31 March, in time for 30 April.
    assert table["score"].fillna(0).tolist() == [610, 620, 0]
    assert len(table) == 3
    assert result["found"] == [{"table": "bureau", "share": 0.6667}]
    about = lake.open_version("gold", "cards", "card-features", 1).manifest
    assert [(s["table"], s["version"]) for s in about["sources"]] == [
        ("accounts", 1),
        ("bureau", 1),
    ]


def test_the_join_is_the_same_as_looking_for_each_row_one_by_one():
    accounts = month_end(60)
    r = np.random.default_rng(4)
    days = [
        (date(2026, 1, 1) + timedelta(days=int(d))).isoformat() for d in r.integers(0, 240, 300)
    ]
    bureau = pd.DataFrame(
        {"customer": [f"{n:06d}" for n in r.integers(0, 70, 300)], "day": days}
        | {"score": r.integers(400, 850, 300), "use": 1.0}
    ).drop_duplicates(["customer", "day"])
    cleaned("accounts", accounts)
    cleaned("bureau", bureau, BUREAU)
    definition = templates.joining(
        "card-features", "accounts", [{"table": "bureau", "columns": ["score"], "within": 60}]
    )
    assert go(definition, versions=READS)[0] == 0
    left, right = silver("accounts"), silver("bureau")
    expected = {}
    for customer, day in zip(left["customer"], left["day"], strict=True):
        mine = right[right["customer"] == customer]
        ages = mine["day"].map(lambda d, day=day: (day - d).days - 5)
        good = mine[(ages >= 0) & (ages <= 60)].sort_values("day")
        expected[customer, day] = good["score"].iloc[-1] if len(good) else None
    table = gold()
    assert len(table) == len(expected) == 480
    for customer, day, score in zip(table["customer"], table["day"], table["score"], strict=True):
        wanted = expected[customer, day]
        assert (wanted is None and pd.isna(score)) or wanted == score


def test_nothing_new_makes_no_new_version_and_new_data_does():
    cleaned("accounts", month_end(50))
    cleaned("bureau", month_end(50, seed=3).rename(columns={"late": "score"}), BUREAU)
    assert go(FEATURES, run="a", versions=READS)[0] == 0
    assert go(FEATURES, run="b", versions=READS)[0] == 0
    assert lake.last_number("gold", "cards", "card-features") == 1
    cleaned("accounts", month_end(50, seed=7), number=2)
    _, result = go(FEATURES, run="c", versions=READS | {"accounts": 2})
    assert result["outputs"]["table"]["dataset"]["number"] == 2


def test_a_table_whose_files_only_add_is_read_with_the_earlier_ones():
    adds = ACCOUNTS.model_copy(update={"adds": True})
    cleaned("accounts", month_end(20, months=MONTHS[:1]), adds, 1)
    cleaned("accounts", month_end(20, seed=2, months=MONTHS[:2]), adds, 2)  # corrects January
    cleaned("bureau", month_end(20).rename(columns={"late": "score"}), BUREAU)
    assert go(FEATURES, versions=READS | {"accounts": 2})[0] == 0
    table = gold().merge(silver("accounts", 2), on=["customer", "day"], suffixes=("", "_newest"))
    assert len(gold()) == 40 and (table["use"] == table["use_newest"]).all()
    assert len(lake.open_version("gold", "cards", "card-features", 1).manifest["sources"]) == 3


@pytest.mark.parametrize(
    ("bureau", "rules", "reason"),
    [
        (month_end(50, first=900), BUREAU, "only 0.0%"),
        (
            month_end(50).assign(defaulted=1),
            rules_of("customer:id", "day:day", "defaulted:yes_no", outcome="defaulted"),
            "happened later",
        ),
        (
            pd.concat([month_end(50), month_end(50, seed=5).assign(late=9)]),
            rules_of("customer:id", "day:day", "use:number", key=["customer", "day", "use"]),
            "several rows",
        ),
        (
            month_end(50),
            rules_of("customer:id", "use:number", key=["customer", "use"], day=None),
            "no day",
        ),
    ],
)
def test_what_stops_a_join(bureau, rules, reason):
    cleaned("accounts", month_end(50))
    assert cleaned("bureau", bureau.rename(columns={"late": "score"}), rules)[0] == 0
    code, result = go(FEATURES, versions=READS)
    assert code == 10 and reason in result["error"]["message"]
    assert lake.versions("gold", "cards", "card-features") == []


def test_tables_cleaned_with_different_keys_are_not_joined(monkeypatch):
    cleaned("accounts", month_end(50))
    monkeypatch.setenv("NEXUS_ID_KEY", "z" * 48)
    cleaned("bureau", month_end(50).rename(columns={"late": "score"}), BUREAU)
    code, result = go(FEATURES, versions=READS)
    assert code == 10 and "different secret keys" in result["error"]["message"]


def test_a_file_that_changed_in_the_storage_stops_the_join():
    cleaned("accounts", month_end(50))
    cleaned("bureau", month_end(50).rename(columns={"late": "score"}), BUREAU)
    path = lake.open_version("silver", "cards", "accounts", 1).file()
    path.write_bytes(path.read_bytes() + b"x")
    code, result = go(FEATURES, versions=READS)
    assert code == 10 and "not the one written" in result["error"]["message"]


# Training sets ---------------------------------------------------------------

LEARN = templates.training_set("card-features", "outcomes")
WHICH = {"card-features": 1, "outcomes": 1}


def ready(accounts: pd.DataFrame, outcomes: pd.DataFrame) -> None:
    alone = templates.joining("card-features", "accounts", [])
    assert cleaned("accounts", accounts)[0] == 0
    assert cleaned("outcomes", outcomes, OUTCOMES)[0] == 0
    assert go(alone, versions={"accounts": 1})[0] == 0


def parts() -> dict[str, pd.DataFrame]:
    made = lake.open_version("training", "cards", "card-default", 1)
    return {split: pd.read_parquet(made.file(lake.split_file(split))) for split in lake.SPLITS}


def test_no_customer_is_in_two_parts_and_the_test_is_later():
    accounts = month_end(1500)
    ready(accounts, outcomes_of(accounts))
    code, result = go(LEARN, versions=WHICH)
    assert code == 0, result["error"]
    found = parts()
    people = [set(table["customer"]) for table in found.values()]
    assert not (people[0] & people[1] or people[0] & people[2] or people[1] & people[2])
    assert all(len(p) > 100 for p in people)
    starts = found["test"]["day"].min()
    for split in ("train", "validation"):  # on the first day of the test, their outcome was known
        assert found[split]["day"].max() + timedelta(days=90) <= starts
    assert list(found["train"].columns) == ["customer", "day", "use", "late", "defaulted"]
    answers = silver("outcomes").set_index(["customer", "day"])["defaulted"]
    for table in found.values():
        same = answers.loc[list(zip(table["customer"], table["day"], strict=True))].to_numpy()
        assert (same == table["defaulted"].to_numpy()).all()
    assert result["parts"]["train"]["rows"] == len(found["train"])
    assert result["outputs"]["test"]["rows"] == len(found["test"])


def test_what_is_missing_is_counted_in_the_three_parts():
    accounts = month_end(1500)
    outcomes = outcomes_of(accounts)
    accounts["use"] = accounts["use"].where(accounts["day"] > accounts["day"].min())  # the oldest
    ready(accounts, outcomes)
    assert go(LEARN, versions=WHICH)[0] == 0
    everything = pd.concat(parts().values())
    said = lake.open_version("training", "cards", "card-default", 1).manifest["columns"]
    missing = {column["name"]: column["missing"] for column in said}
    assert missing["use"] == pytest.approx(everything["use"].isna().mean(), abs=1e-4)
    assert missing["use"] > 0.02


def test_customers_that_never_repeat_all_serve_for_the_test():
    accounts = pd.concat(
        month_end(300, seed=n, months=[day], first=n * 1000) for n, day in enumerate(MONTHS)
    )
    ready(accounts, outcomes_of(accounts))
    assert go(LEARN, versions=WHICH)[0] == 0
    assert len(parts()["test"]) == 300


def test_a_customer_stays_in_the_same_part_when_data_arrives():
    accounts = month_end(800)
    ready(accounts, outcomes_of(accounts))
    go(LEARN, versions=WHICH)
    before = set(parts()["test"]["customer"])
    cleaned("outcomes", outcomes_of(accounts, MONTHS[:-2]), OUTCOMES, 2)
    code, _ = go(LEARN, run="r2", versions=WHICH | {"outcomes": 2})
    assert code == 0
    later = lake.open_version("training", "cards", "card-default", 2)
    assert set(pd.read_parquet(later.file(lake.split_file("test")))["customer"]) == before


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        (lambda t: t.iloc[::2], "not complete"),
        (lambda t: t[t["day"] >= MONTHS[3].isoformat()], "no days to learn from"),
        (lambda t: t.assign(defaulted=0), "always the same"),
        (lambda t: t.assign(day="2020-01-01").drop_duplicates("customer"), "no day in common"),
    ],
)
def test_what_stops_a_training_set(change, reason):
    accounts = month_end(400)
    ready(accounts, change(outcomes_of(accounts)))
    code, result = go(LEARN, versions=WHICH)
    assert code == 10 and reason in result["error"]["message"]
    assert lake.versions("training", "cards", "card-default") == []


# Faults that a review found ---------------------------------------------------------------


def test_an_outcome_that_cannot_be_known_yet_is_not_accepted():
    """Whoever has not failed yet would look as someone who never will."""
    old = "".join(f"{n},2026-01-31,0\n" for n in range(99))
    code, result = cleaned("outcomes", f"customer,day,defaulted\n{old}x,2026-12-01,0\n", OUTCOMES)
    assert code == 0
    assert result["quarantine"]["reasons"] == [
        {"reason": "day: what happens in 90 days was not known yet", "rows": 1}
    ]


def test_repeated_rows_are_found_in_a_file_read_in_pieces(monkeypatch):
    """A piece with an empty value had another type, and equal rows looked different."""
    from nexus_blocks import reading

    monkeypatch.setattr(reading, "BLOCK_BYTES", 256)
    rows = [f"{n:03d},2026-01-31,0.5,{n}" for n in range(200)]
    rows[3] = "003,2026-01-31,0.5,"  # in the first piece only
    content = "\n".join(["customer,day,use,late", *rows, rows[5], "006,2026-01-31,0.5,99"])
    code, result = cleaned("accounts", content)
    assert code == 0, result["error"]
    reasons = {one["reason"]: one["rows"] for one in result["quarantine"]["reasons"]}
    assert reasons == {
        "the same row twice": 1,
        "another row says something else about the same thing": 2,
    }


def test_files_of_two_secret_keys_are_never_read_together(monkeypatch):
    adds = ACCOUNTS.model_copy(update={"adds": True})
    assert cleaned("accounts", "customer,day,use,late\n1,2026-01-31,1,1\n", adds)[0] == 0
    monkeypatch.setenv("NEXUS_ID_KEY", "another secret key, of the same length or more")
    assert cleaned("accounts", "customer,day,use,late\n1,2026-02-28,1,1\n", adds, 2)[0] == 0
    alone = templates.joining("card-features", "accounts", [])
    code, result = go(alone, versions={"accounts": 2})
    assert code == 10 and "NEXUS_ID_KEY" in result["error"]["message"]


def test_only_one_number_of_the_customer_becomes_codes_and_the_others_stay_in_bronze():
    names = ["Número Cliente", "account_id", "teléfono", "Customer Name", "saldo"]
    table = pa.table({name: ["1", "2"] for name in names})
    kinds = {column["name"]: column["kind"] for column in first_idea(table)["columns"]}
    assert list(kinds.values()) == ["id", "personal", "personal", "personal", "whole"]


def test_a_first_table_that_is_known_later_says_so_in_gold():
    late = ACCOUNTS.model_copy(update={"known_after": 30})
    assert cleaned("accounts", "customer,day,use,late\n1,2026-01-31,1,1\n", late)[0] == 0
    assert go(templates.joining("card-features", "accounts", []), versions={"accounts": 1})[0] == 0
    made = lake.open_version("gold", "cards", "card-features", 1)
    assert made.manifest["known_after"] == 30


def test_a_file_cleaned_again_replaces_itself_and_keeps_its_place():
    adds = ACCOUNTS.model_copy(update={"adds": True, "most_bad": 60})
    first = "customer,day,use,late\n1,2026-01-31,77,1\n2,2026-01-31,0.1,1\n3,2026-01-31,0.1,1\n"
    fixes = "customer,day,use,late\n2,2026-01-31,0.9,1\n"
    assert cleaned("accounts", first, adds)[0] == 0
    assert cleaned("accounts", fixes, adds, 2)[0] == 0
    stricter = adds.model_copy(
        update={
            "columns": [
                c.model_copy(update={"most": 1.0}) if c.name == "use" else c for c in adds.columns
            ]
        }
    )
    assert cleaned("accounts", first, stricter, 3)[0] == 0
    alone = templates.joining("card-features", "accounts", [])
    assert go(alone, versions={"accounts": 3})[0] == 0
    assert sorted(gold()["use"]) == [0.1, 0.9]  # without the 77, and with what came after


@pytest.mark.parametrize(
    ("files", "number", "read"),
    [
        ([("a", False)], 1, [1]),
        ([("a", True), ("b", True), ("c", True)], 2, [2, 1]),
        ([("a", True), ("b", False), ("c", True)], 3, [3, 2]),
        ([("a", True), ("b", True), ("a", True)], 3, [2, 3]),
        ([("a", True), ("b", None), ("c", True)], 3, [3, 1]),  # b never became clean
        ([("a", None), ("b", True), ("a", True)], 3, [2, 3]),
    ],
)
def test_which_files_make_a_table(files, number, read):
    found = [
        tables.File(n, name, adds is not False, adds is not None)
        for n, (name, adds) in enumerate(files, 1)
    ]
    assert tables.read_together(found, number) == read


def test_files_whose_rules_changed_are_not_mixed():
    adds = ACCOUNTS.model_copy(update={"adds": True})
    assert cleaned("accounts", "customer,day,use,late\n1,2026-01-31,1,1\n", adds)[0] == 0
    text = rules_of("customer:id", "day:day", "use:text", "late:whole", adds=True)
    assert cleaned("accounts", "customer,day,use,late\n1,2026-02-28,1,1\n", text, 2)[0] == 0
    code, result = go(templates.joining("card-features", "accounts", []), versions={"accounts": 2})
    assert code == 10 and "changed after version 1, in: use" in result["error"]["message"]


def test_a_broken_line_is_refused_without_saying_it():
    content = "customer,day,use,late\n0012345678,2026-01-28,Juan Perez,5512345678,9\n"
    with pytest.raises(reading.Unreadable) as refused:
        upload("accounts", content)
    assert str(refused.value) == (
        "Not every line has the same number of columns. Expected 4 columns, got 5."
    )


def test_long_numbers_of_a_parquet_file_are_exact(tmp_path):
    path = tmp_path / "a.parquet"
    numbers = [12345678901.0, None, 25_000_000_000.0, 0.25, -3.0]
    pd.DataFrame({"x": numbers}).to_parquet(path)
    (piece,) = reading.in_pieces(path)
    assert piece["x"].to_pylist() == ["12345678901", None, "25000000000", "0.25", "-3"]


def test_a_newest_month_without_its_outcomes_stops_the_training_set():
    days = [date(2024 + m // 12, m % 12 + 1, 28) for m in range(30)]
    accounts = month_end(400, months=days)
    outcomes = outcomes_of(accounts, months=days)
    newest = np.flatnonzero(outcomes["day"] == days[-1].isoformat())
    there = np.ones(len(outcomes), bool)
    there[newest[: int(len(newest) * 0.55)]] = False
    outcomes = outcomes[there]
    ready(accounts, outcomes)
    code, result = go(LEARN, versions=WHICH)
    assert code == 10 and "The outcomes of that day" in result["error"]["message"]


def test_names_with_two_hyphens_have_their_folders():
    assert lake.table_folder("silver", "a--b", "c--d").endswith("/a--b/c--d")
    for wrong in ("-a", "a-", "a/b", "..", "A", ""):
        with pytest.raises(ValueError):
            lake.table_folder("silver", wrong, "x")


def test_a_file_can_have_columns_called_as_those_of_the_quarantine():
    content = "customer,day,use,late,_row,_reasons\n1,2026-01-31,?,1,secret,x\n" + "".join(
        f"{n},2026-01-31,1,1,2,y\n" for n in range(2, 40)
    )
    code, result = cleaned("accounts", content)
    assert code == 0, result["error"]
    bad = in_quarantine("accounts")
    assert list(bad.columns[:2]) == ["_row", "_reasons"] and bad["_row_"].tolist() == ["secret"]


def test_a_number_that_does_not_fit_is_not_a_number():
    content = "customer,day,use,late\n1,2026-01-31,1e400,1\n" + "".join(
        f"{n},2026-01-31,1,1\n" for n in range(2, 40)
    )
    _, result = cleaned("accounts", content)
    assert result["quarantine"]["reasons"] == [{"reason": "use: not a number", "rows": 1}]


def test_the_same_customer_written_as_a_decimal_has_the_same_code():
    content = "customer,day,use,late\n123,2026-01-31,1,1\n123.0,2026-02-28,1,1\n"
    assert cleaned("accounts", content)[0] == 0
    assert silver("accounts")["customer"].nunique() == 1


@pytest.mark.parametrize(
    ("name", "content"),
    [("a.parquet", b"PAR1" + b"\x00" * 60 + b"PAR1"), ("a.csv", b"a,b\r1,2\r3,4\r")],
)
def test_a_damaged_file_is_refused_with_words(name, content, tmp_path):
    (tmp_path / name).write_bytes(content)
    with pytest.raises(reading.Unreadable):
        list(reading.in_pieces(tmp_path / name))

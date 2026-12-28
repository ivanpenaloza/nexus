"""The paths of the medallion and the way a version is written: never half, never twice."""

import errno
import json
import os
import random
import subprocess
import sys
import threading
import time
from datetime import date
from pathlib import Path

import pytest

from nexus_blocks import files, lake
from tests import crowd

ACME = "acme-nexus-local"
COLUMNS = [{"name": "a", "type": "whole", "missing": 0.0}]


@pytest.fixture(autouse=True, params=["with hard links", "without hard links"])
def place(request, storage, monkeypatch):
    """Everything here is true on the disk of a computer and on Amazon S3 Files."""
    monkeypatch.setenv("NEXUS_ORGANIZATION", "acme")
    monkeypatch.setattr(os, "link", os.link)  # to put it back at the end
    if request.param == "without hard links":
        crowd.refuse_links()
        monkeypatch.setenv("NO_HARD_LINKS", "yes")
    return storage


without_links = pytest.mark.parametrize("place", ["without hard links"], indirect=True)


def left_behind() -> list[Path]:
    """Drafts, and names that are still a link."""
    return [p for p in files.root().rglob("*") if p.name.endswith(".part") or p.is_symlink()]


def program(*about) -> subprocess.Popen:
    return subprocess.Popen(
        [sys.executable, "-m", "tests.crowd", *map(str, about)],
        cwd=Path(__file__).parent.parent,
        stdout=subprocess.PIPE,
        text=True,
    )


def writes(text: str = "hello", rows: int = 1):
    def write(draft: lake.Draft) -> lake.Version:
        with draft.add(lake.PART) as path:
            path.write_text(text)
        return draft.finish(rows=rows, columns=COLUMNS)

    return write


def test_every_path_is_the_one_that_was_agreed():
    """The tree of the plan, one line for each. S3 and people depend on it: do not change it."""
    table = ("credit-cards", "card-accounts")
    model = ("credit-cards", "card-default")
    day = date(2026, 12, 27)
    parts = [
        lake.version_folder("training", *model, 5) + f"/{lake.split_file(s)}" for s in lake.SPLITS
    ]
    assert [
        lake.version_folder("bronze", *table, 3) + "/" + lake.file_name("accounts.csv"),
        lake.quarantine_folder(*table, 3) + f"/{lake.PART}",
        lake.version_folder("silver", *table, 3) + f"/{lake.PART}",
        lake.version_folder("gold", "credit-cards", "card-features", 2) + f"/{lake.PART}",
        lake.predictions_folder(*model, 4, day, "d000042-3f9a1c") + f"/{lake.PART}",
        lake.performance_folder(*model, 4) + f"/{lake.PART}",
        *parts,
        lake.code_file("credit-cards", "3f9a1c"),
        lake.run_folder("nexus-d000042", "nexus__7") + "/clean/try-1/log.jsonl",
        lake.trained_folder(*model, "3f9a1c") + "/model.ubj",
        lake.model_folder(*model),
    ] == [
        f"{ACME}-bronze/raw/credit-cards/card-accounts/version=v0003/accounts.csv",
        f"{ACME}-bronze/quarantine/credit-cards/card-accounts/version=v0003/part-00000.parquet",
        f"{ACME}-silver/credit-cards/card-accounts/version=v0003/part-00000.parquet",
        f"{ACME}-gold/credit-cards/card-features/version=v0002/part-00000.parquet",
        f"{ACME}-gold/credit-cards/card-default-predictions/model_version=4/date=2026-12-27/"
        "run=d000042-3f9a1c/part-00000.parquet",
        f"{ACME}-gold/credit-cards/card-default-performance/version=v0004/part-00000.parquet",
        f"{ACME}-ml/training-sets/credit-cards/card-default/version=v0005/split=train/part-00000.parquet",
        f"{ACME}-ml/training-sets/credit-cards/card-default/version=v0005/split=validation/"
        "part-00000.parquet",
        f"{ACME}-ml/training-sets/credit-cards/card-default/version=v0005/split=test/part-00000.parquet",
        f"{ACME}-ml/code/credit-cards/3f9a1c.tar.gz",
        f"{ACME}-ml/runs/nexus-d000042/nexus__7/clean/try-1/log.jsonl",
        f"{ACME}-ml/models/credit-cards/card-default/training=3f9a1c/model.ubj",
        f"{ACME}-ml/mlflow/projects/credit-cards/card-default",
    ]


def test_the_name_of_a_bucket_fits_in_s3(monkeypatch):
    monkeypatch.setenv("NEXUS_ORGANIZATION", "a" * lake.LONGEST_ORGANIZATION)
    monkeypatch.setenv("NEXUS_ENVIRONMENT", "production")
    assert len(lake.bucket("bronze") + "-123456789012-us-west-2-an") <= 63
    for wrong in ("a" * 14, "Acme", "../acme", "acme.mx"):
        monkeypatch.setenv("NEXUS_ORGANIZATION", wrong)
        with pytest.raises(ValueError, match="NEXUS_ORGANIZATION"):
            lake.bucket("bronze")


@pytest.mark.parametrize(
    ("uploaded", "kept"),
    [
        ("accounts.csv", "accounts.csv"),
        ("../../etc/passwd.csv", "passwd.csv"),
        ("C:\\Users\\Ana\\Cuentas de enero.CSV", "Cuentas-de-enero.csv"),
        ("_manifest.json", "manifest.json"),
        ("ñ.parquet", "file.parquet"),
    ],
)
def test_the_name_of_an_uploaded_file_cannot_leave_its_folder(uploaded, kept):
    assert lake.file_name(uploaded) == kept


def test_names_that_are_not_folders_are_refused():
    for wrong in ("..", "a/b", "", "Cards", "-a"):
        with pytest.raises(ValueError):
            lake.table_folder("silver", "cards", wrong)
        with pytest.raises(ValueError):
            lake.quarantine_folder(wrong, "accounts", 1)


def test_a_run_that_began_before_stays_where_it_is(storage):
    assert lake.run_folder("d", "a+b") == f"{ACME}-ml/runs/d/a-b"
    (storage / "runs/d/a-b").mkdir(parents=True)
    assert lake.run_folder("d", "a+b") == "runs/d/a-b"


def test_a_version_says_everything_about_itself():
    made, is_new = lake.write_next(
        "gold",
        "cards",
        "features",
        writes(),
        recipe="r1",
        sources=[{"address": "x"}],
    )
    assert is_new and made.number == 1
    kept = json.loads((files.root() / made.folder / lake.MANIFEST).read_text())
    assert (
        kept["rows"] == 1 and kept["columns"] == COLUMNS and kept["sources"] == [{"address": "x"}]
    )
    assert kept["files"][0]["sha256"] == lake.sha256(b"hello") == made.fingerprint
    assert made.file().read_text() == "hello"
    assert lake.open_version("gold", "cards", "features", 1).manifest == kept


def test_a_block_stopped_while_writing_leaves_no_version():
    def dies(draft):
        with draft.add(lake.PART) as path:
            path.write_text("hel")
            raise KeyboardInterrupt

    with pytest.raises(KeyboardInterrupt):
        lake.write_next("gold", "cards", "features", dies, recipe="r")
    assert lake.versions("gold", "cards", "features") == []
    with pytest.raises(lake.LakeError, match="no version 1"):
        lake.open_version("gold", "cards", "features", 1)
    # Another recipe leaves it alone; the same one, in any run, goes on with it.
    other, _ = lake.write_next("gold", "cards", "features", writes("b"), recipe="other")
    made, is_new = lake.write_next("gold", "cards", "features", writes(), recipe="r")
    assert (other.number, made.number, is_new) == (2, 1, True)
    assert made.file().read_text() == "hello"
    assert not left_behind()


def test_a_slow_old_try_cannot_break_what_a_new_one_finished():
    """Airflow can start a second try while the first one, which it lost, is still writing."""

    def slow(draft):
        with draft.add(lake.PART) as path:
            path.write_text("hello, with other bytes")
            again = lake.write_version("silver", "cards", "a", 3, writes(), recipe="r")
            assert again.file().read_text() == "hello"
        return draft.finish(rows=1, columns=COLUMNS)

    made = lake.write_version("silver", "cards", "a", 3, slow, recipe="r")
    assert made.file().read_text() == "hello"


def test_the_same_recipe_never_makes_two_versions():
    first, _ = lake.write_next("gold", "cards", "features", writes(), recipe="r")
    lake.write_next("gold", "cards", "features", writes("other"), recipe="s")
    again, is_new = lake.write_next("gold", "cards", "features", writes(), recipe="r")
    assert again == first and not is_new
    assert lake.last_number("gold", "cards", "features") == 2


def test_a_version_never_changes():
    about = {"layer": "silver", "project": "cards", "name": "accounts", "number": 3}
    made = lake.write_version(**about, write=writes(), recipe="r")
    assert lake.write_version(**about, write=writes("no"), recipe="r") == made
    with pytest.raises(lake.LakeError, match="never change"):
        lake.write_version(**about, write=writes("no"), recipe="other")
    assert made.file().read_text() == "hello"


def test_a_file_that_someone_changed_is_not_read():
    made, _ = lake.write_next("gold", "cards", "features", writes(), recipe="r")
    (files.root() / made.folder / lake.PART).write_text("other")
    with pytest.raises(lake.LakeError, match="not the one written"):
        made.file()
    (files.root() / made.folder / lake.PART).unlink()
    with pytest.raises(lake.LakeError, match="no longer there"):
        made.file()


def test_many_at_once_never_take_the_same_number():
    together, made = threading.Barrier(12), []

    def go(n: int) -> None:
        together.wait()
        # Twelve runs: each has a version of its own, and none is lost.
        made.append(lake.write_next("gold", "cards", "features", writes(f"{n}"), recipe=f"r{n}")[0])

    threads = [threading.Thread(target=go, args=(n,)) for n in range(12)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(v.number for v in made) == list(range(1, 13))
    assert len({v.file().read_text() for v in made}) == 12


def test_two_runs_of_the_same_recipe_at_once_make_one_version():
    together, made = threading.Barrier(8), []

    def go() -> None:
        together.wait()
        made.append(lake.write_next("gold", "cards", "features", writes(), recipe="r")[0])

    threads = [threading.Thread(target=go) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(made) == 8
    assert {v.file().read_text() for v in made} == {"hello"}
    assert len({v.number for v in made}) == len(lake.versions("gold", "cards", "features")) == 1


@without_links
@pytest.mark.parametrize("error", crowd.REFUSALS)
def test_whatever_the_file_system_says_to_a_hard_link_only_the_first_one_wins(error):
    crowd.refuse_links(error)
    assert lake._create("a/x.json", {"n": 1}) is True
    assert lake._create("a/x.json", {"n": 2}) is False
    assert files.read_json("a/x.json") == {"n": 1} and not left_behind()


@without_links
def test_the_first_knows_it_also_when_another_one_ends_its_work(monkeypatch):
    symlink = os.symlink

    def and_another_ends_it(draft, path, **more):
        symlink(draft, path, **more)
        assert lake._end_link(path) == draft

    monkeypatch.setattr(os, "symlink", and_another_ends_it)
    assert lake._create("race/one.json", {"writer": "a"})
    assert not lake._create("race/one.json", {"writer": "b"})
    assert files.read_json("race/one.json") == {"writer": "a"}


def test_many_programs_at_once_have_one_winner_and_nobody_reads_half_a_file():
    writers, rounds = 10, 60
    begin = time.time() + 1.5
    running = [program(f"w{n}", rounds, begin) for n in range(writers)]
    took = [json.loads(one.communicate(timeout=120)[0])["took"] for one in running]
    assert all(one.returncode == 0 for one in running)
    assert sorted(n for one in took for n in one) == list(range(rounds))
    assert not left_behind()


@without_links
@pytest.mark.parametrize("name", [lake.STARTED, lake.PART, lake.MANIFEST])
@pytest.mark.parametrize("moment", crowd.MOMENTS)
def test_a_program_that_dies_at_any_moment_blocks_nobody(moment, name):
    assert program("die", moment, name).wait(timeout=60) == 9
    folder = lake.version_folder("gold", "cards", "features", 1)
    # What the others see before anybody repairs it: all, or nothing.
    is_whole = name == lake.MANIFEST and moment != "before the name"
    assert bool(lake.open_folder(folder)) == is_whole
    other, _ = lake.write_next("gold", "cards", "features", writes("b"), recipe="other")
    made, is_new = lake.write_next("gold", "cards", "features", crowd.write, recipe="r")
    assert made.file().read_text() == crowd.LONG and other.file().read_text() == "b"
    nobody_was_first = name == lake.STARTED and moment == "before the name"
    assert (other.number, made.number) == ((1, 2) if nobody_was_first else (2, 1))
    assert is_new != is_whole
    # The recipe went on in the same place, so what it left as a link is now a file.
    assert not [p for p in left_behind() if p.is_symlink()]


def test_programs_ended_at_any_moment_leave_only_whole_versions():
    chance = random.Random(7)
    for _ in range(12):
        running = [program("versions", 200) for _ in range(2)]
        for one in running:
            assert one.stdout.readline() == "ready\n"
        time.sleep(chance.uniform(0, 0.08))
        for one in running:
            one.kill()
            one.wait()
            one.stdout.close()
        for made in lake.versions("gold", "cards", "features"):
            assert made.file().read_text() == crowd.LONG
    begun = lake.last_number("gold", "cards", "features")
    recipes = [f"r{n}" for n in range(begun + 1)]
    made = [lake.write_next("gold", "cards", "features", crowd.write, recipe=r)[0] for r in recipes]
    assert len({one.number for one in made}) == len(recipes)
    assert lake.versions("gold", "cards", "features") == sorted(made, key=lambda v: v.number)
    assert not [p for p in left_behind() if p.is_symlink()]


@without_links
@pytest.mark.parametrize("stop", [KeyboardInterrupt, OSError(errno.EIO, "the network")])
def test_stopping_between_the_two_steps_never_deletes_what_has_the_name(stop, monkeypatch):

    def stops(*_args):
        raise stop

    with monkeypatch.context() as broken:
        broken.setattr(os, "replace", stops)
        with pytest.raises((KeyboardInterrupt, OSError)):
            lake._create("a/x.json", {"n": 1})
    assert files.read_json("a/x.json") == {"n": 1}
    assert lake._create("a/x.json", {"n": 2}) is False
    assert files.read_json("a/x.json") == {"n": 1} and not left_behind()


@without_links
def test_the_first_one_knows_it_when_the_answer_was_lost(monkeypatch):
    """The network asks again when no answer came, and then the name is already taken: by itself."""
    symlink = os.symlink

    def twice(draft, path):
        symlink(draft, path)
        symlink(draft, path)

    monkeypatch.setattr(os, "symlink", twice)
    assert lake._create("a/x.json", {"n": 1}) is True
    assert files.read_json("a/x.json") == {"n": 1} and not left_behind()


@without_links
def test_two_can_do_the_second_step_at_once(monkeypatch):
    replace = os.replace

    def slower(draft, path):
        replace(draft, path)  # another machine
        replace(draft, path)

    monkeypatch.setattr(os, "replace", slower)
    assert lake._create("a/x.json", {"n": 1}) is True
    assert files.read_json("a/x.json") == {"n": 1} and not left_behind()


@without_links
def test_a_link_that_a_person_made_is_left_alone():
    (files.root() / "a").mkdir()
    (files.root() / "other.json").write_text('{"n": 0}')
    (files.root() / "a/x.json").symlink_to("../other.json")
    assert lake._create("a/x.json", {"n": 1}) is False
    assert files.read_json("a/x.json") == {"n": 0} and not list(files.root().rglob("*.part"))


def test_the_places_of_a_project_cover_every_path_of_its_own():
    places = lake.places_of("retail-risk")
    for layer in ("bronze", "silver", "gold", "training"):
        assert lake.table_folder(layer, "retail-risk", "x").rsplit("/", 1)[0] in places
    for path in (
        lake.quarantine_folder("retail-risk", "x", 1),
        lake.performance_folder("retail-risk", "m", 1),
        lake.model_folder("retail-risk", "m"),
        lake.code_file("retail-risk", "abc"),
    ):
        assert any(path.startswith(f"{place}/") for place in places), path
    assert not any("retail-risk-2" in place for place in places)

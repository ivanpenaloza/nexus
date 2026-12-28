"""The folder and Nexus end equal, and what a person wrote is never lost."""

import json
import os
import shutil
import threading

import pytest
from fake_nexus import FakeNexus

from nexus_editor.mirror import LARGEST, MOST_FILES, Mirror
from nexus_editor.nexus import Closed, Refused, Unreachable


@pytest.fixture
def nexus():
    return FakeNexus(a_py="one", sub__b_py="two")


@pytest.fixture
def mirror(tmp_path, nexus):
    made = Mirror(tmp_path / "work", tmp_path / "notes", nexus)
    made.open()
    return made


def turns(mirror, times=3):
    for _ in range(times):
        mirror.turn()


def here(mirror) -> dict[str, str]:
    return {
        str(file.relative_to(mirror.folder)): file.read_text()
        for file in mirror.folder.rglob("*")
        if file.is_file()
    }


def test_opening_brings_every_file(mirror, nexus):
    assert here(mirror) == {"a.py": "one", "sub/b.py": "two"} == nexus.texts()
    assert mirror.not_saved() is None and nexus.said == []


def test_what_is_written_goes_to_nexus_once_it_is_quiet(mirror, nexus):
    (mirror.folder / "a.py").write_text("one more ñ")
    mirror.turn()
    assert nexus.texts()["a.py"] == "one" and mirror.state()["waiting"] == ["a.py"]
    mirror.turn()
    assert nexus.texts()["a.py"] == "one more ñ" and mirror.not_saved() is None
    turns(mirror)
    assert nexus.said == [("save", "a.py")]  # and never again


def test_a_new_file_a_new_name_and_one_that_goes_away(mirror, nexus):
    (mirror.folder / "new").mkdir()
    (mirror.folder / "a.py").rename(mirror.folder / "new" / "c.py")
    (mirror.folder / "sub" / "b.py").unlink()
    turns(mirror)
    assert nexus.texts() == {"new/c.py": "one"}
    assert nexus.said[0] == ("save", "new/c.py")  # first the new one, so nothing is ever missing


def test_what_changes_in_nexus_arrives(mirror, nexus):
    nexus.write("a.py", "from another")
    nexus.write("deep/er/d.py", "new")
    del nexus.kept["sub/b.py"]
    mirror.turn()
    assert here(mirror) == {"a.py": "from another", "deep/er/d.py": "new"}
    assert not (mirror.folder / "sub").exists()
    turns(mirror)
    assert nexus.said == []


def test_both_changed_the_same_file_and_the_person_chooses(mirror, nexus):
    for keep, left in (("mine", "mine"), ("theirs", "theirs")):
        (mirror.folder / "a.py").write_text("mine")
        nexus.write("a.py", "theirs")
        turns(mirror)
        assert here(mirror)["a.py"] == "mine" and nexus.texts()["a.py"] == "theirs"
        there = mirror.state()["conflicts"]["a.py"]
        assert open(there).read() == "theirs" and "two places" in mirror.not_saved()
        mirror.resolve("a.py", keep)
        turns(mirror)
        assert here(mirror)["a.py"] == left == nexus.texts()["a.py"]
        assert mirror.not_saved() is None
        (mirror.folder / "a.py").write_text("one")
        turns(mirror)


def test_a_conflict_that_changes_again_in_nexus_shows_the_newest(mirror, nexus):
    (mirror.folder / "a.py").write_text("mine")
    nexus.write("a.py", "theirs")
    turns(mirror)
    nexus.write("a.py", "theirs again")
    turns(mirror)
    assert mirror.theirs("a.py").read_text() == "theirs again"
    mirror.resolve("a.py", "mine")
    turns(mirror)
    assert nexus.texts()["a.py"] == "mine"


def test_both_wrote_the_same(mirror, nexus):
    (mirror.folder / "a.py").write_text("equal")
    nexus.write("a.py", "equal")
    turns(mirror)
    assert mirror.not_saved() is None and nexus.said == []


def test_deleted_on_one_side_and_changed_on_the_other_stays(mirror, nexus):
    (mirror.folder / "a.py").unlink()
    nexus.write("a.py", "changed there")
    (mirror.folder / "sub/b.py").write_text("changed here")
    del nexus.kept["sub/b.py"]
    turns(mirror)
    assert here(mirror) == {"a.py": "changed there", "sub/b.py": "changed here"} == nexus.texts()


def test_a_folder_that_disappears_never_empties_nexus(mirror, nexus):
    shutil.rmtree(mirror.folder)
    turns(mirror)
    assert here(mirror) == {"a.py": "one", "sub/b.py": "two"} == nexus.texts()
    assert nexus.said == []


def test_the_last_file_comes_back(tmp_path):
    nexus = FakeNexus(a_py="one")
    mirror = Mirror(tmp_path / "work", tmp_path / "notes", nexus)
    mirror.open()
    (mirror.folder / "other.py").write_text("x")
    turns(mirror)
    (mirror.folder / "a.py").unlink()
    turns(mirror)
    assert nexus.texts() == {"other.py": "x"}
    (mirror.folder / "other.py").unlink()
    turns(mirror)
    assert here(mirror) == {"other.py": "x"}


def test_what_nexus_does_not_accept_is_said_and_not_repeated(mirror, nexus):
    (mirror.folder / "bad name.py").write_text("x")
    (mirror.folder / "large.txt").write_text("x" * (LARGEST + 1))
    (mirror.folder / "picture.png").write_bytes(b"\x89PNG\xff\x00")
    turns(mirror, 5)
    refused = mirror.state()["refused"]
    assert "letters, numbers" in refused["bad name.py"] and "200 KB" in refused["large.txt"]
    assert "with text" in refused["picture.png"]
    assert nexus.said == [("save", "bad name.py")]
    (mirror.folder / "bad name.py").rename(mirror.folder / "good_name.py")
    for name in ("large.txt", "picture.png"):
        (mirror.folder / name).unlink()
    turns(mirror)
    assert mirror.not_saved() is None and "good_name.py" in nexus.texts()


def test_what_tools_leave_and_links_stay_here(mirror, nexus, tmp_path):
    (tmp_path / "outside.txt").write_text("secret")
    os.symlink(tmp_path / "outside.txt", mirror.folder / "link.txt")
    os.symlink(tmp_path, mirror.folder / "links")
    for place in ("__pycache__/a.pyc", ".git/config", ".vscode/settings.json", "sub/venv/x.py"):
        file = mirror.folder / place
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("x")
    turns(mirror)
    assert set(nexus.texts()) == {"a.py", "sub/b.py"} and nexus.said == []


IGNORED = ("env/a.py", "venv/b.py", "node_modules/c.js", "sub/__pycache__/d.py", ".github/e.yml")


def test_what_nexus_has_in_a_folder_of_tools_is_kept_equal(tmp_path):
    nexus = FakeNexus(a_py="one", old_pyc="text")
    for path in IGNORED:
        nexus.write(path, "from Nexus")
    mirror = Mirror(tmp_path / "work", tmp_path / "notes", nexus)
    mirror.open()
    turns(mirror)
    assert here(mirror) == nexus.texts() and len(nexus.kept) == 7
    assert nexus.said == [] and mirror.not_saved() is None

    # The person writes one, deletes another and leaves a new one, which is not of the model.
    (mirror.folder / "env/a.py").write_text("from here")
    (mirror.folder / "venv/b.py").unlink()
    (mirror.folder / "env/new.py").write_text("of a tool")
    nexus.write("node_modules/c.js", "again from Nexus")
    del nexus.kept[".github/e.yml"]
    turns(mirror)
    assert sorted(nexus.said) == [("remove", "venv/b.py"), ("save", "env/a.py")]
    assert nexus.texts()["env/a.py"] == "from here" and "env/new.py" not in nexus.kept
    assert here(mirror) == nexus.texts() | {"env/new.py": "of a tool"}
    assert mirror.not_saved() is None


def test_a_file_that_is_already_in_a_folder_of_tools_does_not_wait_forever(mirror, nexus):
    (mirror.folder / "env").mkdir()
    (mirror.folder / "env/same.py").write_text("equal")
    (mirror.folder / "env/other.py").write_text("mine")
    turns(mirror)
    nexus.write("env/same.py", "equal")
    nexus.write("env/other.py", "theirs")
    turns(mirror)
    assert mirror.state()["waiting"] == [] and list(mirror.state()["conflicts"]) == ["env/other.py"]
    mirror.resolve("env/other.py", "mine")
    turns(mirror)
    assert nexus.texts()["env/other.py"] == "mine" and mirror.not_saved() is None


def test_deleted_there_and_changed_here_in_a_folder_of_tools_is_not_forgotten(mirror, nexus):
    nexus.write("env/a.py", "one")
    turns(mirror)
    (mirror.folder / "env/a.py").write_text("written here")
    del nexus.kept["env/a.py"]
    mirror.turn()
    real, nexus.save = nexus.save, lambda *_: (_ for _ in ()).throw(Unreachable("No answer."))
    mirror.turn()
    nexus.save = real
    turns(mirror)
    assert nexus.texts()["env/a.py"] == "written here" and mirror.not_saved() is None


def test_never_through_a_folder_that_is_a_link(mirror, nexus, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "b.py").write_text("of another place")
    os.symlink(outside, mirror.folder / "linked")
    os.symlink(outside, mirror.folder / "env")
    for path in ("linked/b.py", "linked/deep/new.py", "env/b.py"):
        nexus.write(path, "from Nexus")
    turns(mirror)
    assert [file.name for file in outside.iterdir()] == ["b.py"]
    assert (outside / "b.py").read_text() == "of another place"
    refused = mirror.state()["refused"]
    assert sorted(refused) == ["env/b.py", "linked/b.py", "linked/deep/new.py"]
    assert "link" in refused["linked/b.py"] and nexus.said == []

    # A folder that becomes a link: what is behind it is not of the model, and stays.
    shutil.move(mirror.folder / "sub", tmp_path / "moved")
    os.symlink(tmp_path / "moved", mirror.folder / "sub")
    turns(mirror)
    assert "sub/b.py" not in nexus.kept and (tmp_path / "moved/b.py").read_text() == "two"


def test_what_is_written_during_a_download_is_not_lost(mirror, nexus):
    nexus.write("a.py", "theirs")
    nexus.write("new.py", "theirs")
    real = nexus.text

    def slow(path):
        (mirror.folder / path).write_text("written meanwhile")
        return real(path)

    nexus.text = slow
    mirror.turn()
    assert here(mirror)["a.py"] == here(mirror)["new.py"] == "written meanwhile"
    assert mirror.state()["waiting"] == ["a.py", "new.py"]
    nexus.text = real
    turns(mirror)
    assert sorted(mirror.state()["conflicts"]) == ["a.py", "new.py"]  # and the person chooses


def test_a_file_deleted_there_just_before_its_download(mirror, nexus):
    nexus.write("a.py", "theirs")
    real = nexus.text

    def gone(path):
        raise Refused(404, "not-found", "That is no longer there.")

    nexus.text = gone
    mirror.turn()
    assert mirror.state()["waiting"] == ["a.py"]
    nexus.text = real
    mirror.turn()
    assert here(mirror)["a.py"] == "theirs"


def test_the_state_never_waits_for_a_slow_nexus(mirror, nexus):
    """The windows go on being told, also what they have to save."""
    (mirror.folder / "a.py").write_text("mine")
    mirror.turn()
    asked, goes_on, real = threading.Event(), threading.Event(), nexus.files

    def slow():
        asked.set()
        goes_on.wait(60)
        return real()

    nexus.files = slow
    turning = threading.Thread(target=mirror.turn)
    turning.start()
    assert asked.wait(60)
    try:
        # And in the middle of a look, what waits is not taken as saved.
        assert mirror.state()["waiting"] == ["a.py"] and "not saved yet" in mirror.not_saved()
    finally:
        goes_on.set()
        turning.join(60)
    assert mirror.not_saved() is None


def test_nexus_does_not_answer_for_a_while(mirror, nexus):
    nexus.down = Unreachable("Nexus does not answer.")
    (mirror.folder / "a.py").write_text("written meanwhile")
    turns(mirror)
    assert "saved later" in mirror.not_saved() and not mirror.is_closed
    nexus.down = None
    turns(mirror)
    assert nexus.texts()["a.py"] == "written meanwhile" and mirror.not_saved() is None


def test_after_the_session_ends_nothing_is_asked_until_it_opens_again(mirror, nexus):
    nexus.down = Closed(401, "no-session", "Your session in Nexus ended.")
    (mirror.folder / "a.py").write_text("later")
    mirror.turn()
    assert mirror.state()["closed"] and "Open this model again" in mirror.not_saved()
    nexus.down = None
    mirror.turn()
    assert nexus.said == []
    mirror.open()
    turns(mirror)
    assert nexus.texts()["a.py"] == "later"


def test_the_container_starts_again(mirror, nexus, tmp_path):
    """What changed meanwhile on each side is still known."""
    (mirror.folder / "a.py").write_text("mine")
    nexus.write("sub/b.py", "theirs")
    again = Mirror(mirror.folder, mirror.notes, nexus)
    again.open()
    turns(again)
    assert here(again) == {"a.py": "mine", "sub/b.py": "theirs"} == nexus.texts()


def test_notes_that_were_lost_do_not_lose_the_files(mirror, nexus):
    (mirror.folder / "a.py").write_text("mine")
    (mirror.notes / "agreed.json").write_text("{half")
    again = Mirror(mirror.folder, mirror.notes, nexus)
    again.open()
    turns(again)
    assert list(again.state()["conflicts"]) == ["a.py"] and here(again)["a.py"] == "mine"


def test_too_many_files_stop_it_before_anything_is_sent(mirror, nexus):
    for number in range(MOST_FILES + 1):
        (mirror.folder / f"f{number}.py").write_text("x")
    turns(mirror)
    assert "too many" in mirror.not_saved() and nexus.said == []


def test_a_file_that_becomes_a_folder(mirror, nexus):
    (mirror.folder / "a.py").unlink()
    (mirror.folder / "a.py").mkdir()
    (mirror.folder / "a.py" / "inside.py").write_text("x")
    turns(mirror, 5)
    assert nexus.texts() == {"a.py/inside.py": "x", "sub/b.py": "two"}


def test_the_notes_are_whole(mirror):
    notes = json.loads((mirror.notes / "agreed.json").read_text())
    assert set(notes["files"]) == {"a.py", "sub/b.py"} and notes["workspace"] == 1


def test_opening_waits_for_a_look_with_the_key_of_before(mirror, nexus):
    """Its refusal arrives late, and it is not of the key that opens now."""
    asked, go_on, files = threading.Event(), threading.Event(), nexus.files

    def late():
        nexus.files = files
        asked.set()
        assert go_on.wait(60)
        raise Closed(401, "no-session", "Your session in Nexus ended.")

    nexus.files = late
    before = threading.Thread(target=mirror.turn)
    before.start()
    assert asked.wait(60)
    problems = []

    def open_again():
        try:
            mirror.open()
        except Unreachable as no:
            problems.append(no)

    opening = threading.Thread(target=open_again)
    opening.start()
    opening.join(0.2)  # enough for it to begin; if it is slower, there is nothing to see
    go_on.set()
    before.join(60)
    opening.join(60)
    assert problems == [] and not mirror.is_closed and mirror.not_saved() is None


def test_it_opens_with_a_problem_that_only_there_can_be_solved(mirror, nexus):
    libraries = mirror.folder / "libs"
    libraries.mkdir()
    for number in range(MOST_FILES + 1):
        (libraries / f"{number}.py").touch()
    mirror.open()
    assert "too many files" in mirror.not_saved()
    shutil.rmtree(libraries)
    turns(mirror)
    assert mirror.not_saved() is None
    nexus.down = Unreachable("Nexus does not answer.")
    with pytest.raises(Unreachable):
        mirror.open()


def test_a_model_made_again_with_the_same_name_is_another_one(mirror, nexus):
    """Its versions begin again, so the same numbers are not the same files."""
    (mirror.folder / "sub/b.py").write_text("mine")
    nexus.write("gone.py", "only of the old one")
    mirror.turn()
    nexus.workspace, nexus.said = 2, []
    nexus.kept = {"a.py": (nexus.kept["a.py"][0], "new"), "sub/b.py": (2, "also new")}
    again = Mirror(mirror.folder, mirror.notes, nexus)
    again.open()
    turns(again)
    # What the person did not write follows Nexus; what they did, they choose.
    assert here(again) == {"a.py": "new", "sub/b.py": "mine"} and nexus.said == []
    assert list(again.conflicts) == ["sub/b.py"]


def test_an_open_conflict_is_not_of_the_model_made_again(mirror, nexus):
    (mirror.folder / "a.py").write_text("mine")
    version = nexus.write("a.py", "of the old one")
    turns(mirror)
    assert list(mirror.conflicts) == ["a.py"]
    nexus.workspace, nexus.kept["a.py"] = 2, (version, "of the new one")
    turns(mirror)
    mirror.resolve("a.py", "theirs")
    assert here(mirror)["a.py"] == "of the new one" and mirror.not_saved() is None


def test_the_notes_of_an_older_version_are_still_good(mirror, nexus):
    notes = mirror.notes / "agreed.json"
    notes.write_text(json.dumps(json.loads(notes.read_text())["files"]))
    nexus.write("a.py", "newer")
    again = Mirror(mirror.folder, mirror.notes, nexus)
    again.open()
    assert here(again)["a.py"] == "newer" and not again.conflicts
    assert json.loads(notes.read_text())["workspace"] == 1


def seen(mirror, path):
    return (mirror.folder / path).stat().st_mtime_ns / 1e6


def test_what_a_window_had_not_saved_comes_back(mirror, nexus):
    left = [
        {"path": "a.py", "text": "typed during the cut", "seen": seen(mirror, "a.py")},
        {"path": "new/c.py", "text": "new", "seen": 0},
    ]
    mirror.bring_back(left)
    mirror.open()
    turns(mirror)
    assert nexus.texts() == {"a.py": "typed during the cut", "sub/b.py": "two", "new/c.py": "new"}
    mirror.bring_back(left)  # as when the answer was lost and it is asked again
    turns(mirror)
    assert mirror.not_saved() is None and mirror.state()["conflicts"] == {}


def test_what_comes_back_is_never_written_over_what_another_person_wrote(mirror, nexus):
    before = seen(mirror, "a.py") - 5000
    nexus.write("a.py", "of another person")
    turns(mirror)
    mirror.bring_back([{"path": "a.py", "text": "mine", "seen": before}])
    turns(mirror)
    assert list(mirror.state()["conflicts"]) == ["a.py"]
    assert nexus.texts()["a.py"] == "of another person" and here(mirror)["a.py"] == "mine"
    mirror.resolve("a.py", "mine")
    turns(mirror)
    assert nexus.texts()["a.py"] == "mine"


@pytest.mark.parametrize("path", ["", "../out.py", "/tmp/out.py", "sub/../../out.py", "link/x.py"])
def test_what_comes_back_stays_in_the_folder(mirror, tmp_path, path):
    (tmp_path / "other").mkdir()
    (mirror.folder / "link").symlink_to(tmp_path / "other")
    mirror.bring_back([{"path": path, "text": "x", "seen": 0}])
    assert not (tmp_path / "out.py").exists() and not list((tmp_path / "other").iterdir())


def test_a_result_that_is_not_code_does_not_stop_a_training(mirror, nexus):
    (mirror.folder / "numbers.npy").write_bytes(b"\x93NUMPY\xff")
    (mirror.folder / "charts.ipynb").write_text("x" * (LARGEST + 1))
    turns(mirror)
    assert set(mirror.state()["refused"]) == {"numbers.npy", "charts.ipynb"}  # it is still said
    assert mirror.not_saved() is None
    # The code that a training would take from before, or would not find, does stop it.
    (mirror.folder / "a.py").write_bytes(b"\xff")
    turns(mirror)
    assert mirror.not_saved().startswith("a.py is not saved")
    (mirror.folder / "a.py").write_text("one")
    (mirror.folder / "c.py").write_bytes(b"\xff")
    turns(mirror)
    assert mirror.not_saved().startswith("c.py is not saved")

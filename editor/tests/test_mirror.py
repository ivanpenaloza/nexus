"""The folder and Nexus end equal, and what a person wrote is never lost."""

import json
import os
import shutil

import pytest

from nexus_editor.mirror import LARGEST, MOST_FILES, Mirror
from nexus_editor.nexus import Closed, Refused, Unreachable


class FakeNexus:
    """The rules of api/nexus_api/making/workspace.py that matter here."""

    def __init__(self, **files: str) -> None:
        self.count, self.kept, self.said = 0, {}, []
        self.down: Exception | None = None
        for path, text in files.items():
            self.write(path.replace("__", "/").replace("_py", ".py"), text)

    def write(self, path: str, text: str) -> int:
        """As another person does from Nexus."""
        self.count += 1
        self.kept[path] = (self.count, text)
        return self.count

    def texts(self) -> dict[str, str]:
        return {path: text for path, (_, text) in self.kept.items()}

    def _up(self) -> None:
        if self.down:
            raise self.down

    def files(self):
        self._up()
        return {"files": [{"path": p, "version": v} for p, (v, _) in self.kept.items()]}

    def text(self, path):
        self._up()
        version, text = self.kept[path]
        return {"path": path, "version": version, "text": text}

    def save(self, path, text, version):
        self._up()
        self.said.append(("save", path))
        if " " in path:
            raise Refused(422, "bad-name", "Use letters, numbers, . - and _ in names.")
        if version is None and path in self.kept:
            raise Refused(409, "name-taken", "That name is already used here.")
        if version is not None and path not in self.kept:
            raise Refused(409, "file-gone", "Someone deleted this file.")
        if version is not None and self.kept[path][0] != version:
            raise Refused(409, "changed", "Someone saved this file.")
        return self.write(path, text)

    def remove(self, path, version):
        self._up()
        self.said.append(("remove", path))
        if len(self.kept) == 1:
            raise Refused(409, "last-file", "A model needs one file or more.")
        if self.kept[path][0] != version:
            raise Refused(409, "changed", "Someone saved this file.")
        del self.kept[path]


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
    assert set(json.loads((mirror.notes / "agreed.json").read_text())) == {"a.py", "sub/b.py"}

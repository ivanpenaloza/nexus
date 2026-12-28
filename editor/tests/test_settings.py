"""What Nexus writes in the settings of a person never takes the place of what they chose."""

import json

import pytest

from nexus_editor.__main__ import FIRST, give, prepare

WANTED = {"update.mode": "none", "extensions.autoUpdate": False}


@pytest.fixture
def files(tmp_path):
    return tmp_path / "User" / "settings.json", tmp_path / "given.json"


def test_the_first_time(files):
    give(FIRST, *files)
    assert json.loads(files[0].read_text()) == FIRST


@pytest.mark.parametrize("empty", ["", " \n", "{}", "{\n}\n"])
def test_a_file_without_settings(files, empty):
    files[0].parent.mkdir()
    files[0].write_text(empty)
    give(WANTED, *files)
    assert json.loads(files[0].read_text()) == WANTED


def test_what_a_person_has_stays_with_their_comments(files):
    settings, _ = files
    settings.parent.mkdir()
    settings.write_text(
        """// mine {
{
  // "extensions.autoUpdate": true,
  "update.mode": "manual", /* why */
  "editor.fontSize": 18, "a.place": "http://x",
}
"""
    )
    give(WANTED, *files)
    assert (
        settings.read_text()
        == """// mine {
{
  "extensions.autoUpdate": false,
  // "extensions.autoUpdate": true,
  "update.mode": "manual", /* why */
  "editor.fontSize": 18, "a.place": "http://x",
}
"""
    )


def test_what_a_person_took_away_does_not_come_back(files):
    """VS Code takes a setting out of the file when they choose what it brings."""
    give(WANTED, *files)
    files[0].write_text('{"editor.fontSize": 18}')
    give(WANTED | {"new.one": 1}, *files)
    assert json.loads(files[0].read_text()) == {"new.one": 1, "editor.fontSize": 18}


def test_a_file_that_is_not_understood_is_left_as_it_is(files):
    files[0].parent.mkdir()
    files[0].write_text("half")
    give(WANTED, *files)
    assert files[0].read_text() == "half"


@pytest.mark.parametrize("damaged", ["null", "5", "{", '[{"a": 1}, 2]'])
def test_vs_code_starts_whatever_these_files_say(tmp_path, monkeypatch, damaged):
    monkeypatch.setattr("nexus_editor.__main__.DEBUGGER", tmp_path / "debugpy")
    monkeypatch.setattr("nexus_editor.__main__.shutil.which", lambda _: None)
    (tmp_path / ".nexus").mkdir()
    (tmp_path / ".nexus" / "given.json").write_text(damaged)
    prepare(tmp_path, "x" * 32)
    assert (tmp_path / ".nexus" / "door.json").exists()

"""Small files of the storage, that others read while they are written."""

import json
import threading
from pathlib import Path

import pytest

from nexus_blocks import files


def test_two_tries_that_write_the_same_file_never_mix(storage):
    """Airflow can start a second try while the first one, which it lost, is still writing."""
    wrong, stop = [], threading.Event()

    def writes(n: int) -> None:
        for _ in range(60):
            files.write_json("run/result.json", {"n": n, "long": str(n) * 50_000})

    def reads() -> None:
        while not stop.is_set():
            found = files.read_json("run/result.json")
            if found and found["long"] != str(found["n"]) * 50_000:
                wrong.append(found["n"])

    writers = [threading.Thread(target=writes, args=(n,)) for n in (1, 2, 3)]
    reader = threading.Thread(target=reads)
    [t.start() for t in [*writers, reader]]
    [t.join() for t in writers]
    stop.set()
    reader.join()
    assert not wrong
    assert [p.name for p in (storage / "run").iterdir()] == ["result.json"]


def test_a_file_that_cannot_be_written_leaves_the_one_before(storage, monkeypatch):
    files.write_json("run/result.json", {"n": 1})

    def full(*_args):
        raise OSError("no space left")

    monkeypatch.setattr(files, "on_disk", full)
    with pytest.raises(OSError, match="no space"):
        files.write_json("run/result.json", {"n": 2})
    assert files.read_json("run/result.json") == {"n": 1}
    assert [p.name for p in (storage / "run").iterdir()] == ["result.json"]


def test_a_file_that_another_machine_has_just_written_is_found(storage, monkeypatch):
    """What a folder of the network did not have is remembered, until the folder is opened."""
    path, ask = storage / "run/result.json", files.ask_again
    path.parent.mkdir()

    def asks(folder: Path) -> None:
        path.write_text(json.dumps({"n": 1}))
        ask(folder)

    monkeypatch.setattr(files, "ask_again", asks)
    assert files.read_json("run/result.json") == {"n": 1}


def test_what_is_not_there_is_nothing(storage):
    assert files.read_json("run/result.json") is None
    (storage / "run").mkdir()
    assert files.read_json("run/result.json") is None

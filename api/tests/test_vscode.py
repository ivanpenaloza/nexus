"""Writing a model in VS Code: the real program beside it, and the real API."""

import shutil
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import timedelta

import pytest
from nexus_editor.nexus import refusal
from sqlalchemy import select

from nexus_api import db
from nexus_api.making import editors
from nexus_api.models import AccountSession, EditorKey, Training, WorkspaceCopy
from tests.test_assistant_ideas import offered
from tests.test_datasets import P, working  # noqa: F401
from tests.test_editors_contract import Beside
from tests.test_making import (  # noqa: F401
    M,
    W,
    bank,
    ok,
    prepare,
    quick,
    ready,
    runner,
    save,
    studio,
)

MODEL = "card-default"


@pytest.fixture
def beside(client, tmp_path, monkeypatch):
    def ask(self, method, path, body=None):
        headers = {"Authorization": f"Bearer {self.key}"}
        got = client.request(method, f"/api/editor{path}", json=body, headers=headers)
        if got.status_code >= 400:
            raise refusal(got.status_code, got.content)
        return got.json()

    made = Beside(tmp_path / "home", ask, monkeypatch)
    monkeypatch.setattr(editors, "_connect", lambda: made.editors)
    yield made
    made.close()


def open_it(person, beside):
    entrance = editors.Entrance(**ok(person.post(f"{M}/vscode")))
    folder = beside.folder(entrance)
    return folder, beside.benches.of(str(folder))


def turns(bench, times=3):
    for _ in range(times):
        bench.mirror.turn()


def texts(person) -> dict[str, str]:
    return {file["path"]: file["text"] for file in ok(person.get(W))["files"]}


def test_a_model_is_written_in_vscode(studio, runner, beside):  # noqa: F811
    assert ok(studio.get(W))["has_vscode"] is True
    folder, bench = open_it(studio, beside)
    assert (folder / "training/trees.py").read_text() == texts(studio)["training/trees.py"]

    (folder / "features/ratios.py").write_text("HALF = 0.5\n")
    (folder / "README.md").unlink()
    turns(bench)
    there = texts(studio)
    assert there["features/ratios.py"] == "HALF = 0.5\n" and "README.md" not in there
    save(studio, "nexus.yaml", lambda text: text.replace("rounds: 25", "rounds: 20"))
    turns(bench)
    assert "rounds: 20" in (folder / "nexus.yaml").read_text()

    actions = [one["action"] for one in ok(studio.get(f"{P}/activity"))]
    assert {"code.vscode-opened", "code.file-added", "code.removed"} <= set(actions)


def test_what_is_only_on_the_screen_of_vscode_is_trained(studio, runner, beside):  # noqa: F811
    folder, _ = open_it(studio, beside)

    def save_all():
        (folder / "features/ratios.py").write_text("HALF = 0.25\n")

    with beside.window(folder, save_all):
        begun = ok(studio.post(f"{M}/trainings"), 201)
    assert texts(studio)["features/ratios.py"] == "HALF = 0.25\n"
    with db.new_session() as session:
        trained = session.scalar(select(Training).where(Training.number == int(begun["key"])))
        assert trained.files["features/ratios.py"] == "HALF = 0.25\n"


@pytest.mark.parametrize("change", ["kind", "restore", "open-code"])
def test_no_change_of_the_files_loses_what_is_on_the_screen(studio, runner, beside, change):  # noqa: F811
    begun = ok(studio.post(f"{M}/trainings"), 201)
    runner.finish()
    before = ok(studio.post(f"{W}/kind", json={"kind": "network"}))["undo"]
    folder, bench = open_it(studio, beside)
    with beside.window(folder, lambda: (folder / "README.md").write_text("just written")):
        if change == "kind":
            after = ok(studio.post(f"{W}/kind", json={"kind": "trees"}))
            assert texts(studio)["README.md"] == "just written"
        elif change == "restore":
            after = ok(studio.post(f"{W}/restore", json={"code": before}))
        else:
            after = ok(studio.post(f"{M}/trainings/{begun['key']}/open-code"))
    turns(bench)
    assert not bench.mirror.conflicts
    assert (folder / "README.md").read_text() == texts(studio)["README.md"]
    ok(studio.post(f"{W}/restore", json={"code": after["undo"]}))
    assert texts(studio)["README.md"] == "just written"


def test_what_is_not_saved_is_said_before_training(studio, runner, beside):  # noqa: F811
    folder, _ = open_it(studio, beside)
    with beside.window(folder, lambda: (folder / "my notes.txt").write_text("x")):
        said = studio.post(f"{M}/trainings")
    assert said.status_code == 409 and said.json()["detail"]["error"] == "not-saved"
    assert "my notes.txt is not saved" in said.json()["detail"]["message"]


def test_training_never_needs_vscode(studio, runner, beside):  # noqa: F811
    """Not without a window, with one that was left with a problem, nor with VS Code off."""
    folder, _ = open_it(studio, beside)
    (folder / "my notes.txt").write_text("x")
    ok(studio.post(f"{M}/trainings"), 201)
    runner.finish()
    beside.turn_off()
    ok(studio.post(f"{M}/trainings"), 201)


def test_vscode_cannot_train_nor_read_a_training(client, studio, runner, beside):  # noqa: F811
    """What the code of people says never goes to a place that has internet."""
    key = ok(studio.post(f"{M}/trainings"), 201)["key"]
    _, bench = open_it(studio, beside)
    headers = {"Authorization": f"Bearer {bench.nexus.key}"}
    assert client.post("/api/editor/trainings", headers=headers).status_code == 404
    assert client.get(f"/api/editor/trainings/{key}", headers=headers).status_code == 404


def test_how_the_files_are_is_said_without_them(studio, grace, runner, beside):  # noqa: F811
    asked, all_of_it = ok(studio.get(f"{W}/state")), ok(studio.get(W))
    assert asked == {name: all_of_it[name] for name in asked}
    assert set(all_of_it) - set(asked) == {"files", "folders", "training_set", "undo"}
    assert asked["kind"] == "trees" and asked["has_vscode"] is True and asked["why_not"] is None
    save(studio, "nexus.yaml", lambda text: text.replace("train:", "trains:"))
    broken = ok(studio.get(f"{W}/state"))
    assert broken["kind"] == "other" and "nexus.yaml" in broken["why_not"]
    assert grace.get(f"{W}/state").status_code == 403  # not in the project


def test_a_folder_deleted_in_vscode_leaves_one_copy(studio, runner, beside):  # noqa: F811
    opened_code = ok(studio.post(f"{W}/kind", json={"kind": "network"}))["undo"]
    folder, bench = open_it(studio, beside)
    (folder / "many").mkdir()
    for number in range(25):
        (folder / f"many/{number}.py").write_text(str(number))
    turns(bench)
    everything = texts(studio)
    shutil.rmtree(folder / "many")
    turns(bench)
    assert not [path for path in texts(studio) if path.startswith("many/")]
    with db.new_session() as session:
        copies = session.scalars(select(WorkspaceCopy).order_by(WorkspaceCopy.id)).all()
        assert len(copies) == 2 and dict(copies[-1].files) == everything
    # So what was done before can still be undone.
    ok(studio.post(f"{W}/restore", json={"code": opened_code}))


def test_a_folder_with_another_name_leaves_nothing_behind(studio, runner, beside):  # noqa: F811
    folder, bench = open_it(studio, beside)
    (folder / "one").mkdir()
    (folder / "one/a.py").write_text("a")
    turns(bench)
    for before, after in (("one", "two"), ("two", "three")):
        (folder / before).rename(folder / after)
        turns(bench)
    assert not {"one", "two"} & set(ok(studio.get(W))["folders"])
    # Nor after an undo, which writes every folder down.
    undo = ok(studio.post(f"{W}/kind", json={"kind": "network"}))["undo"]
    ok(studio.post(f"{W}/restore", json={"code": undo}))
    turns(bench)
    (folder / "three").rename(folder / "four")
    turns(bench)
    assert "three" not in ok(studio.get(W))["folders"]
    (folder / "one").write_text("now a file")  # its name is free
    turns(bench)
    assert texts(studio)["one"] == "now a file" and bench.mirror.not_saved() is None


def test_only_a_training_needs_all_the_code(studio, runner, beside):  # noqa: F811
    folder, _ = open_it(studio, beside)
    with beside.window(folder, lambda: (folder / "more.py").write_bytes(b"\xff\xfe")):
        assert studio.post(f"{M}/trainings").status_code == 409
        undo = ok(studio.post(f"{W}/kind", json={"kind": "network"}))["undo"]
        ok(studio.post(f"{W}/restore", json={"code": undo}))
        (folder / "more.py").unlink()
    # What the code leaves, as a model or a picture, is not something that a training needs.
    with beside.window(folder, lambda: (folder / "model.ubj").write_bytes(b"\xff\xfe")):
        ok(studio.post(f"{M}/trainings"), 201)


def test_opening_is_written_once_in_a_while(studio, runner, beside):  # noqa: F811
    for _ in range(3):
        open_it(studio, beside)
    actions = [one["action"] for one in ok(studio.get(f"{P}/activity"))]
    assert actions.count("code.vscode-opened") == 1


def test_two_people_and_the_same_file(studio, runner, beside):  # noqa: F811
    folder, bench = open_it(studio, beside)
    (folder / "README.md").write_text("mine")
    save(studio, "README.md", lambda _: "theirs")
    turns(bench)
    assert texts(studio)["README.md"] == "theirs" and list(bench.mirror.conflicts) == ["README.md"]
    bench.mirror.resolve("README.md", "mine")
    turns(bench)
    assert texts(studio)["README.md"] == "mine"


def test_the_key_opens_one_model_and_nothing_else(client, studio, runner, beside):  # noqa: F811
    _, bench = open_it(studio, beside)
    key = {"Authorization": f"Bearer {bench.nexus.key}"}
    assert client.get("/api/editor/files", headers=key).status_code == 200
    for path in ("/accounts/session", "/projects", W, f"{M}/trainings", f"{P}/activity"):
        assert client.get(f"/api{path}", headers=key).status_code == 401, path
    # And the session of a person is not a key.
    mine = {"Authorization": f"Bearer {studio.token}"}
    assert client.get("/api/editor/files", headers=mine).status_code == 401
    # Opening again closes the key before.
    open_it(studio, beside)
    assert client.get("/api/editor/files", headers=key).status_code == 401


def test_opening_twice_at_once_leaves_a_key_that_works(studio, runner, beside):  # noqa: F811
    """Two tabs, or a page that is loaded twice: each opening closes the key of the other."""
    with ThreadPoolExecutor(4) as people:
        said = list(people.map(lambda _: studio.post(f"{M}/vscode").status_code, range(8)))
    assert said == [200] * 8
    _, bench = beside.benches.open_ones.popitem()
    turns(bench, 1)
    assert not bench.mirror.is_closed and bench.mirror.not_saved() is None


def test_who_waits_to_open_holds_nothing(studio, runner, beside, monkeypatch):  # noqa: F811
    """With a VS Code that hangs, the connections of the others would run out."""
    monkeypatch.setattr(editors, "MOST_TURN", 0.01)
    held = []

    @contextmanager
    def taken(*whose):
        held.append(db.get_engine().pool.checkedout())
        with real(*whose), real(*whose):  # another opening has the turn
            yield

    real = editors.one_at_a_time
    monkeypatch.setattr(editors, "one_at_a_time", taken)
    said = studio.post(f"{M}/vscode")
    assert said.status_code == 503 and "still opening" in said.json()["detail"]["message"]
    monkeypatch.setattr(editors, "one_at_a_time", real)
    open_it(studio, beside)  # the turn was given back
    assert held == [0]


def test_logging_out_while_it_waits_to_open(client, studio, runner, beside, monkeypatch):  # noqa: F811
    @contextmanager
    def log_out(*_):
        with db.new_session() as other:
            other.query(AccountSession).delete()
            other.commit()
        yield

    monkeypatch.setattr(editors, "one_at_a_time", log_out)
    assert studio.post(f"{M}/vscode").status_code == 401


def test_it_closes_with_the_session_or_the_role(client, studio, grace, runner, beside):  # noqa: F811
    body = {"email": grace.email, "role": "editor"}
    ok(studio.put(f"{P}/members", json=body))
    _, bench = open_it(grace, beside)
    ok(studio.put(f"{P}/members", json=body | {"role": "viewer"}))
    turns(bench, 1)
    assert bench.mirror.is_closed and "no longer change" in bench.mirror.not_saved()
    assert grace.post(f"{M}/vscode").status_code == 403

    _, bench = open_it(studio, beside)
    with db.new_session() as session:
        for one in session.scalars(select(AccountSession)):
            one.expires_at -= timedelta(days=2)
        session.commit()
    turns(bench, 1)
    assert "Your session in Nexus ended" in bench.mirror.not_saved()


def test_when_vscode_is_not_there(bank, runner, beside, monkeypatch):  # noqa: F811
    assert bank.post(f"{M}/vscode").status_code == 409  # without files yet
    ok(bank.post(W), 201)
    beside.turn_off()
    said = bank.post(f"{M}/vscode")
    assert said.status_code == 503 and "simple editor" in said.json()["detail"]["message"]
    monkeypatch.setattr(editors, "_connect", lambda: None)
    assert bank.post(f"{M}/vscode").status_code == 404
    assert ok(bank.get(W))["has_vscode"] is False


def test_the_chat_offers_kiro_only_to_who_has_vscode(studio, grace, runner, beside):  # noqa: F811
    ok(studio.put(f"{P}/members", json={"email": grace.email, "role": "viewer"}))

    page = "/p/retail-risk/models/card-default/editor"
    assert "Kiro" in offered(studio, page)[1]
    _, for_grace = offered(grace, page)
    assert "Kiro" not in for_grace and "earlier training" in for_grace


def test_the_keys_are_kept_as_digests(studio, runner, beside):  # noqa: F811
    _, bench = open_it(studio, beside)
    with db.new_session() as session:
        kept = session.query(EditorKey).one()
        assert bench.nexus.key not in (kept.digest, kept.session_digest)


def test_what_was_typed_while_vscode_was_cut_reaches_nexus(studio, runner, beside):  # noqa: F811
    folder, bench = open_it(studio, beside)
    file = folder / "README.md"
    seen = file.stat().st_mtime_ns / 1e6
    left = {"unsaved": [{"path": "README.md", "text": "typed during the cut", "seen": seen}]}
    ok(studio.post(f"{M}/vscode", json=left))
    turns(bench)
    assert file.read_text() == "typed during the cut" and bench.mirror.not_saved() is None
    assert bench.mirror.nexus.text("README.md")["text"] == "typed during the cut"
    too_long = {"unsaved": [{"path": "README.md", "text": "x" * 200_001}]}
    assert studio.post(f"{M}/vscode", json=too_long).status_code == 422

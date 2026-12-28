"""Writing a model in VS Code: the real program beside it, and the real API."""

from datetime import timedelta

import pytest
from nexus_editor.nexus import refusal
from sqlalchemy import select

from nexus_api import db
from nexus_api.making import editors
from nexus_api.models import AccountSession, EditorKey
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


def test_a_model_is_written_and_trained_in_vscode(studio, runner, beside):  # noqa: F811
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

    # Train saves first what was just written.
    (folder / "features/ratios.py").write_text("HALF = 0.25\n")
    asked = {"folder": str(folder)}
    begun = beside.client.post("/train", json=asked).json()
    assert begun["name"] == "Run 1" and texts(studio)["features/ratios.py"] == "HALF = 0.25\n"
    again = beside.client.post("/train", json=asked)
    assert again.status_code == 409 and "already training" in again.json()["message"]
    runner.finish()
    ended = beside.client.get("/training", params=asked | {"key": begun["key"]}).json()
    assert ended["state"] == "finished" and ended["validation"]["auc"] > 0.6 and ended["log"]
    actions = [one["action"] for one in ok(studio.get(f"{P}/activity"))]
    assert {"code.vscode-opened", "code.file-added", "code.removed"} <= set(actions)


def test_a_training_stops_from_vscode(studio, runner, beside):  # noqa: F811
    folder, _ = open_it(studio, beside)
    key = beside.client.post("/train", json={"folder": str(folder)}).json()["key"]
    stopped = beside.client.post("/stop", json={"folder": str(folder), "key": key}).json()
    assert stopped["state"] == "stopped"


def test_what_is_not_saved_is_said_before_training(studio, runner, beside):  # noqa: F811
    folder, _ = open_it(studio, beside)
    (folder / "my notes.txt").write_text("x")
    said = beside.client.post("/train", json={"folder": str(folder)})
    assert said.status_code == 409 and "my notes.txt is not saved" in said.json()["message"]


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
    assert said.status_code == 503 and "editor of Nexus" in said.json()["detail"]["message"]
    monkeypatch.setattr(editors, "_connect", lambda: None)
    assert bank.post(f"{M}/vscode").status_code == 404
    assert ok(bank.get(W))["has_vscode"] is False


def test_the_keys_are_kept_as_digests(studio, runner, beside):  # noqa: F811
    _, bench = open_it(studio, beside)
    with db.new_session() as session:
        kept = session.query(EditorKey).one()
        assert bench.nexus.key not in (kept.digest, kept.session_digest)

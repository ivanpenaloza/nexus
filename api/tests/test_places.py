import io

import pandas as pd

from tests.conftest import scored_csv


def with_states(ada, project, evaluations):
    ada.post(
        f"/projects/{project}/models", json={"key": "pd", "name": "PD", "model_type": "binary"}
    )
    ada.post(f"/projects/{project}/models/pd/versions", json={"notes": "second"})
    frame = pd.read_csv(io.BytesIO(scored_csv()))
    frame["state_code"] = [f"{9 + i % 2:02d}" for i in range(len(frame))]
    file = {"file": ("scores.csv", frame.to_csv(index=False).encode(), "text/csv")}
    upload = ada.post(f"/projects/{project}/uploads", files=file).json()["id"]
    answers = []
    for changes in evaluations:
        body = {
            "name": "An evaluation",
            "model": "pd",
            "upload_id": upload,
            "columns": {"prediction": "score", "target": "defaulted", "region": "state_code"},
        }
        answers.append(ada.post(f"/projects/{project}/evaluations", json=body | changes))
    return answers


def test_places_are_in_order_of_time_and_keep_only_the_last_repeat(ada, project):
    august = {"data_from": "2026-08-01", "data_to": "2026-08-31"}
    july = {"data_from": "2026-07-01", "data_to": "2026-07-31"}
    first, *_, last = with_states(
        ada,
        project,
        [
            {"version": 1, **august},
            {"version": 2, **july},
            {"version": 1, **july},
            {"version": 1, "columns": {"prediction": "score", "target": "defaulted"}},
            {"version": 1, **august},
        ],
    )
    places = ada.get(f"/projects/{project}/models/pd/places").json()

    found = [(e["data_from"], e["version"]) for e in places["evaluations"]]
    assert found == [("2026-07-01", 1), ("2026-07-01", 2), ("2026-08-01", 1)]
    assert places["evaluations"][-1]["id"] == last.json()["id"] != first.json()["id"]
    assert {r["code"] for r in places["evaluations"][0]["regions"]} == {"09", "10"}
    assert "ks" in {k["name"] for k in places["kpis"]}


def test_a_model_without_states_has_no_places(ada, project):
    with_states(ada, project, [])
    answer = ada.get(f"/projects/{project}/models/pd/places")
    assert answer.json() == {"kpis": [], "evaluations": []}


def test_dates_in_the_wrong_order_are_refused(ada, project):
    wrong = {"version": 1, "data_from": "2026-08-02", "data_to": "2026-08-01"}
    assert with_states(ada, project, [wrong])[0].status_code == 422


def test_names_of_sample_people_cannot_be_taken(client):
    body = {"email": "Lucia@Nexus.Example", "password": "correct horse"}
    assert client.post("/api/accounts/sign-up", json=body).status_code == 422

import pytest

from nexus_api.routers import comparisons

from .conftest import scored_csv


@pytest.fixture
def evaluations(ada, project) -> list[int]:
    """The same scores evaluated for March and April, with another cut in April."""
    comparisons._margins.cache_clear()
    ada.post(
        f"/projects/{project}/models", json={"key": "pd", "name": "PD", "model_type": "binary"}
    )
    files = {"file": ("scores.csv", scored_csv(), "text/csv")}
    upload = ada.post(f"/projects/{project}/uploads", files=files).json()
    ids = []
    for month, cut in ((4, 0.7), (3, 0.5)):
        body = {
            "name": f"Month {month}",
            "model": "pd",
            "version": 1,
            "upload_id": upload["id"],
            "columns": {"prediction": "score", "target": "defaulted"},
            "options": {"threshold": cut},
            "checks": [{"kpi": "auc", "operator": ">=", "threshold": 0.7}],
            "data_from": f"2026-0{month}-01",
            "data_to": f"2026-0{month}-28",
        }
        ids.append(ada.post(f"/projects/{project}/evaluations", json=body).json()["id"])
    return ids


def test_history_is_in_order_of_the_records(ada, project, evaluations):
    history = ada.get(f"/projects/{project}/models/pd/history").json()
    assert [e["name"] for e in history["evaluations"]] == ["Month 3", "Month 4"]
    assert history["evaluations"][0]["checks"][0]["threshold"] == 0.7
    assert history["evaluations"][0]["kpis"]["auc"] > 0.5


def test_margins_say_what_could_be_luck(ada, project, evaluations):
    april, march = evaluations
    path = f"/projects/{project}/evaluations/{april}/margins?against={march}"
    found = ada.get(path).json()
    assert found["same_records"]
    assert found["ranges"]["auc"] == [0, 0]  # the same scores
    assert found["ranges"]["recall"][1] < 0  # a higher cut always finds fewer
    assert ada.get(f"{path}999").status_code == 404


def settings(chosen, **changes):
    first = {"evaluations": chosen, "baseline": chosen[0], "charts": ["kpis", "luck"]}
    return first | changes


def test_a_comparison_is_saved_changed_and_removed(ada, project, evaluations):
    path = f"/projects/{project}/comparisons"
    body = {"name": " Spring ", "settings": settings(evaluations, hidden=[evaluations[1]])}
    saved = ada.post(path, json=body)
    assert saved.status_code == 201, saved.text
    one = f"{path}/{saved.json()['id']}"
    assert ada.get(one).json()["name"] == "Spring"
    assert [c["name"] for c in ada.get(path).json()] == ["Spring"]

    changed = ada.patch(one, json={"settings": settings(evaluations, charts=["table"])}).json()
    assert (changed["name"], changed["settings"]["charts"]) == ("Spring", ["table"])
    assert ada.delete(one).status_code == 204
    assert ada.get(path).json() == []
    said = [a["action"] for a in ada.get(f"/projects/{project}/activity").json()]
    assert said[:3] == ["comparison.removed", "comparison.changed", "comparison.saved"]


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"baseline": 999}, 422),
        ({"evaluations": [1]}, 422),
        ({"charts": ["pie"]}, 422),
        ({"charts": ["table", "table"]}, 422),
        ({"hidden": [1, 2]}, 422),  # something must be left to see
        ({"evaluations": [1, 999], "baseline": 1}, 404),
    ],
)
def test_what_makes_no_sense_is_not_saved(ada, project, evaluations, changes, code):
    assert sorted(evaluations) == [1, 2]
    body = {"name": "Wrong", "settings": settings(evaluations, **changes)}
    assert ada.post(f"/projects/{project}/comparisons", json=body).status_code == code


def test_viewers_open_comparisons_but_do_not_change_them(ada, grace, project, evaluations):
    path = f"/projects/{project}/comparisons"
    body = {"name": "Spring", "settings": settings(evaluations)}
    saved = ada.post(path, json=body).json()
    assert grace.get(path).status_code == 403
    ada.put(f"/projects/{project}/members", json={"email": "grace@bank.com", "role": "viewer"})
    assert len(grace.get(path).json()) == 1
    assert grace.post(path, json=body).status_code == 403
    assert grace.delete(f"{path}/{saved['id']}").status_code == 403

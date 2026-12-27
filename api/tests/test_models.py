import pytest


@pytest.fixture
def model(ada, project):
    answer = ada.post(
        "/projects/retail-risk/models",
        json={
            "key": "pd-cards",
            "name": "PD cards",
            "model_type": "binary",
            "description": "Default in 12 months",
        },
    )
    assert answer.status_code == 201, answer.text
    return answer.json()


def test_a_registered_model_starts_with_version_one_in_development(ada, model):
    assert [(v["version"], v["stage"]) for v in model["versions"]] == [(1, "development")]
    assert ada.get("/projects/retail-risk/models").json()[0]["key"] == "pd-cards"


def test_unknown_model_type_and_repeated_key_are_refused(ada, model):
    odd = ada.post(
        "/projects/retail-risk/models", json={"key": "x1", "name": "X", "model_type": "ranking"}
    )
    assert odd.json()["detail"]["error"] == "unknown-model-type"
    again = ada.post(
        "/projects/retail-risk/models",
        json={"key": "pd-cards", "name": "X", "model_type": "binary"},
    )
    assert again.json()["detail"]["error"] == "key-taken"


def test_putting_a_version_in_production_retires_the_previous_one(ada, model):
    base = "/projects/retail-risk/models/pd-cards/versions"
    assert ada.post(base, json={"notes": "retrained on 2026 data"}).json()["version"] == 2
    ada.put(f"{base}/1/stage", json={"stage": "production"})
    ada.put(f"{base}/2/stage", json={"stage": "production"})

    versions = ada.get("/projects/retail-risk/models/pd-cards").json()["versions"]
    assert [(v["version"], v["stage"]) for v in versions] == [(1, "retired"), (2, "production")]

    log = ada.get("/projects/retail-risk/activity").json()
    changes = [line for line in log if line["action"] == "model.stage-changed"]
    assert changes[0]["target"] == "pd-cards v2"
    assert changes[0]["detail"] == {"before": "development", "after": "production"}


def test_only_an_owner_changes_stages(ada, grace, model):
    ada.put("/projects/retail-risk/members", json={"email": "grace@bank.com", "role": "editor"})
    answer = grace.put(
        "/projects/retail-risk/models/pd-cards/versions/1/stage", json={"stage": "production"}
    )
    assert answer.status_code == 403


def test_the_catalog_lists_model_types_with_their_kpis(ada):
    catalog = {item["name"]: item for item in ada.get("/catalog").json()}
    assert {"binary", "multiclass", "regression"} <= set(catalog)
    assert "ks" in {k["name"] for k in catalog["binary"]["kpis"]}
    assert set(catalog["binary"]["roles"]) == {"prediction", "target"}

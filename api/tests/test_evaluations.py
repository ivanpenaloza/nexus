import pytest

from tests.conftest import scored_csv


@pytest.fixture
def upload(ada, project):
    ada.post(
        "/projects/retail-risk/models",
        json={"key": "pd-cards", "name": "PD cards", "model_type": "binary"},
    )
    answer = ada.post(
        "/projects/retail-risk/uploads", files={"file": ("scores.csv", scored_csv(), "text/csv")}
    )
    assert answer.status_code == 201, answer.text
    return answer.json()


def evaluation(upload, **changes):
    body = {
        "name": "March portfolio",
        "model": "pd-cards",
        "version": 1,
        "upload_id": upload["id"],
        "columns": {
            "prediction": "score",
            "target": "defaulted",
            "latitude": "lat",
            "longitude": "lng",
            "id": "customer_id",
        },
        "segments": ["region"],
        "checks": [{"kpi": "ks", "operator": ">=", "threshold": 0.3}],
    }
    return body | changes


def test_an_upload_reports_its_rows_and_columns(upload):
    assert upload["rows"] == 600
    columns = {c["name"]: c for c in upload["columns"]}
    assert columns["score"]["kind"] == "number"
    assert columns["region"]["kind"] == "text"
    assert columns["region"]["distinct"] == 2


def test_an_evaluation_produces_kpis_segments_charts_and_a_map(ada, upload):
    started = ada.post("/projects/retail-risk/evaluations", json=evaluation(upload))
    assert started.status_code == 201, started.text
    summary = started.json()
    assert summary["status"] == "succeeded"
    assert summary["checks_passed"] is True
    assert summary["rows"] == 600
    assert [k["label"] for k in summary["headline"]] == ["AUC", "Gini", "KS", "Average precision"]
    assert summary["headline"][0]["unit"] == "ratio"

    detail = ada.get(f"/projects/retail-risk/evaluations/{summary['id']}").json()
    report = detail["report"]
    assert {s["value"] for s in report["segments"]} == {"north", "south"}
    assert "map" in {c["type"] for c in report["charts"]}
    assert detail["version"] == 1

    listed = ada.get("/projects/retail-risk/evaluations", params={"model": "pd-cards"}).json()
    assert [e["name"] for e in listed] == ["March portfolio"]


def test_a_failed_check_is_reported_not_hidden(ada, upload):
    body = evaluation(upload, checks=[{"kpi": "ks", "operator": ">=", "threshold": 0.99}])
    summary = ada.post("/projects/retail-risk/evaluations", json=body).json()
    assert summary["status"] == "succeeded"
    assert summary["checks_passed"] is False


@pytest.mark.parametrize(
    ("changes", "error"),
    [
        ({"columns": {"prediction": "score"}}, "missing-columns"),
        (
            {"columns": {"prediction": "score", "target": "defaulted", "weight": "lat"}},
            "unknown-roles",
        ),
        ({"columns": {"prediction": "score", "target": "nope"}}, "no-such-column"),
        ({"segments": ["nope"]}, "no-such-column"),
        ({"model": "nope"}, "not-found"),
        ({"version": 9}, "not-found"),
        ({"upload_id": 999}, "not-found"),
    ],
)
def test_a_mapping_that_cannot_work_is_refused_before_anything_runs(ada, upload, changes, error):
    answer = ada.post("/projects/retail-risk/evaluations", json=evaluation(upload, **changes))
    assert answer.status_code in (404, 422)
    assert answer.json()["detail"]["error"] == error
    assert ada.get("/projects/retail-risk/evaluations").json() == []


def test_data_the_model_type_cannot_use_fails_with_the_reason(ada, upload):
    body = evaluation(
        upload, columns={"prediction": "score", "target": "lat"}, checks=[], segments=[]
    )
    summary = ada.post("/projects/retail-risk/evaluations", json=body).json()
    assert summary["status"] == "failed"
    assert summary["error"] == "the target column 'lat' must contain only 0 and 1"


def test_files_that_are_not_tables_are_refused(ada, project):
    text = ada.post(
        "/projects/retail-risk/uploads", files={"file": ("notes.txt", b"hello", "text/plain")}
    )
    assert text.json()["detail"]["error"] == "unsupported-file"
    empty = ada.post(
        "/projects/retail-risk/uploads", files={"file": ("empty.csv", b"a,b\n", "text/csv")}
    )
    assert empty.json()["detail"]["error"] == "empty-file"
    broken = ada.post(
        "/projects/retail-risk/uploads",
        files={"file": ("broken.parquet", b"not parquet", "application/octet-stream")},
    )
    assert broken.json()["detail"]["error"] == "unreadable-file"


def test_a_file_of_another_project_cannot_be_evaluated(ada, upload):
    ada.post("/projects", json={"key": "other", "name": "Other"})
    ada.post(
        "/projects/other/models",
        json={"key": "pd-cards", "name": "PD cards", "model_type": "binary"},
    )
    answer = ada.post("/projects/other/evaluations", json=evaluation(upload))
    assert answer.json()["detail"]["error"] == "not-found"


def test_uploads_and_evaluations_are_in_the_activity_log(ada, upload):
    ada.post("/projects/retail-risk/evaluations", json=evaluation(upload))
    actions = [line["action"] for line in ada.get("/projects/retail-risk/activity").json()]
    assert actions[:3] == ["evaluation.succeeded", "evaluation.started", "file.uploaded"]

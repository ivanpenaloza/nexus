from fastapi.testclient import TestClient

from nexus_kpi.api import app

client = TestClient(app)


def csv(table) -> bytes:
    return table.to_csv(index=False).encode()


def test_health_and_catalog():
    assert client.get("/kpi/healthz").json() == {"status": "ok"}
    names = {m["name"] for m in client.get("/kpi/model-types").json()}
    assert {"binary", "categorical"} <= names


def test_evaluate_upload(binary_table):
    response = client.post(
        "/kpi/evaluate",
        data={"model_type": "binary", "threshold": "0.4"},
        files={"file": ("scores.csv", csv(binary_table), "text/csv")},
    )
    assert response.status_code == 200
    body = response.json()
    confusion = next(k for k in body["kpis"] if k["name"] == "binary.confusion")
    assert confusion["summary"]["threshold"] == 0.4
    assert len(body["figures"]) == 7


def test_evaluate_errors(binary_table):
    file = {"file": ("scores.csv", csv(binary_table), "text/csv")}
    assert client.post("/kpi/evaluate", data={"model_type": "nope"}, files=file).status_code == 404
    assert client.post("/kpi/evaluate", data={"model_type": "binary"}).status_code == 400
    bad = {"file": ("scores.csv", b"a,b\n1,2\n", "text/csv")}
    assert client.post("/kpi/evaluate", data={"model_type": "binary"}, files=bad).status_code == 422
    blocked = client.post(
        "/kpi/evaluate", data={"model_type": "binary", "s3_uri": "s3://other-bucket/x.csv"}
    )
    assert blocked.status_code == 403

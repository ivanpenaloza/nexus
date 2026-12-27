import pytest

from nexus_api.db import new_session
from nexus_api.models import AuditRecord, Evaluation

from .conftest import scored_csv

CITY = {"west": -99.4, "south": 19.1, "east": -98.8, "north": 19.7}
CENTRE = [[-99.2, 19.3], [-99.0, 19.3], [-99.0, 19.5], [-99.2, 19.5]]


@pytest.fixture
def evaluation(ada, project) -> str:
    """The path of a finished evaluation around Mexico City."""
    ada.post(
        f"/projects/{project}/models", json={"key": "pd", "name": "PD", "model_type": "binary"}
    )
    files = {"file": ("march.csv", scored_csv(), "text/csv")}
    upload = ada.post(f"/projects/{project}/uploads", files=files).json()
    columns = {
        "prediction": "score",
        "target": "defaulted",
        "id": "customer_id",
        "latitude": "lat",
        "longitude": "lng",
    }
    body = {"name": "March", "model": "pd", "upload_id": upload["id"], "columns": columns}
    done = ada.post(f"/projects/{project}/evaluations", json=body).json()
    assert done["status"] == "succeeded", done["error"]
    return f"/projects/{project}/evaluations/{done['id']}"


@pytest.fixture
def viewer(ada, grace, project):
    ada.put(f"/projects/{project}/members", json={"email": "grace@bank.com", "role": "viewer"})
    return grace


def tools(person, project) -> list[tuple[str, str]]:
    return [(t["kind"], t["name"]) for t in person.get(f"/projects/{project}/tools").json()]


def test_a_project_starts_with_a_country_map_and_more_can_be_added(ada, project):
    assert tools(ada, project) == [("country_map", "Country map")]
    path = f"/projects/{project}/tools"
    added = ada.post(path, json={"kind": "street_map", "name": " Streets of Mérida "})
    assert added.status_code == 201, added.text
    tool = added.json()
    assert tool["settings"] == {"state": None, "areas": []}
    areas = [{"id": "a1", "name": "South", "states": ["27", "31"]}]
    ada.patch(f"{path}/{tool['id']}", json={"settings": {"state": "31", "areas": areas}})

    changed = ada.patch(f"{path}/{tool['id']}", json={"kind": "column_map"}).json()

    assert changed["name"] == "Streets of Mérida"
    assert changed["settings"]["areas"][0]["states"] == ["27", "31"]  # nothing is lost
    assert ada.delete(f"{path}/{tool['id']}").status_code == 204
    assert tools(ada, project) == [("country_map", "Country map")]
    said = [a["action"] for a in ada.get(f"/projects/{project}/activity").json()]
    assert said[:4] == ["tool.removed", "tool.changed", "tool.changed", "tool.added"]


@pytest.mark.parametrize(
    "settings",
    [
        {"areas": [{"id": "a", "name": "Nothing"}]},
        {"areas": [{"id": "a", "name": "Both", "states": ["01"], "polygon": CENTRE}]},
        {"areas": [{"id": "a", "name": "A line", "polygon": CENTRE[:2]}]},
        {"areas": [{"id": "a", "name": "No such state", "states": ["33"]}]},
        {"areas": [{"id": "a", "name": n, "states": ["01"]} for n in ("One", "Two")]},
        {"state": "33"},
        {"colour": "red"},
    ],
)
def test_wrong_settings_are_refused(ada, project, settings):
    body = {"kind": "area_map", "name": "Regions", "settings": settings}
    assert ada.post(f"/projects/{project}/tools", json=body).status_code == 422


def test_viewers_see_the_maps_but_cannot_change_them(ada, viewer, project):
    path = f"/projects/{project}/tools"
    [tool] = viewer.get(path).json()
    assert viewer.post(path, json={"kind": "street_map", "name": "Mine"}).status_code == 403
    assert viewer.patch(f"{path}/{tool['id']}", json={"name": "Mine"}).status_code == 403
    assert viewer.delete(f"{path}/{tool['id']}").status_code == 403


def test_a_map_of_another_project_is_not_found(ada, grace, project):
    grace.post("/projects", json={"key": "other", "name": "Other"})
    [tool] = grace.get("/projects/other/tools").json()
    assert ada.delete(f"/projects/{project}/tools/{tool['id']}").status_code == 404


def test_borders_are_for_people_who_signed_in(ada, client):
    assert client.get("/api/borders/states").status_code == 401
    assert len(ada.get("/borders/states").json()["features"]) == 32
    assert ada.get("/borders/names").json()["09015"] == "Cuauhtémoc"
    capital = ada.get("/borders/states/09")
    assert len(capital.json()["features"]) == 16
    assert capital.headers["content-encoding"] == "gzip"
    assert ada.get("/borders/states/40").status_code == 422


def test_everyone_sees_places_and_hexagons_with_enough_records(viewer, evaluation):
    found = viewer.get(f"{evaluation}/municipalities", params={"state": "09"}).json()
    assert len(found) > 5 and all(m["code"].startswith("09") for m in found)
    assert min(m["rows"] for m in found) >= 5
    answer = viewer.get(f"{evaluation}/hexagons", params={**CITY, "level": 2}).json()
    assert answer["metres"] == 2000
    assert min(h["rows"] for h in answer["hexagons"]) >= 5
    assert viewer.get(f"{evaluation}/hexagons", params={**CITY, "level": 9}).status_code == 422


def test_only_editors_open_records_and_it_is_written_down_once(ada, viewer, project, evaluation):
    refused = viewer.get(f"{evaluation}/records", params=CITY)
    assert refused.status_code == 403
    for _ in range(3):  # moving the map asks again
        found = ada.get(f"{evaluation}/records", params=CITY).json()
    assert found["total"] == len(found["records"]) > 500
    assert set(found["records"][0]) == {"lng", "lat", "id", "prediction", "outcome", "details"}
    with new_session() as db:
        opened = db.query(AuditRecord).filter_by(action="records.opened").all()
        assert [(line.user_name, line.target) for line in opened] == [("ada@bank.com", "March")]


def test_an_area_is_measured_by_editors_and_seen_by_everyone_once_saved(
    ada, viewer, project, evaluation
):
    shape = {"polygon": CENTRE}
    assert viewer.post(f"{evaluation}/area", json=shape).status_code == 403
    drawn = ada.post(f"{evaluation}/area", json=shape).json()
    assert 300 < drawn["rows"] < 600 and drawn["kpis"]["ks"] > 0.3
    far = {"polygon": [[-90, 20], [-89, 20], [-89, 21]]}
    assert ada.post(f"{evaluation}/area", json=far).json() is None

    areas = [{"id": "centre", "name": "Centre", **shape}, {"id": "far", "name": "Far", **far}]
    body = {"kind": "area_map", "name": "Regions", "settings": {"areas": areas}}
    tool = ada.post(f"/projects/{project}/tools", json=body).json()
    number = evaluation.rsplit("/", 1)[1]
    seen = viewer.get(
        f"/projects/{project}/tools/{tool['id']}/areas", params={"evaluation": number}
    ).json()
    assert seen == [{"id": "centre", "numbers": drawn}, {"id": "far", "numbers": None}]


def test_an_evaluation_without_results_has_no_map(ada, project, evaluation):
    with new_session() as db:
        db.get(Evaluation, int(evaluation.rsplit("/", 1)[1])).status = "failed"
        db.commit()
    answer = ada.get(f"{evaluation}/municipalities", params={"state": "09"})
    assert answer.status_code == 409


def test_the_country_map_knows_that_the_file_has_positions(ada, project, evaluation):
    places = ada.get(f"/projects/{project}/models/pd/places").json()
    [found] = places["evaluations"]
    assert found["has_positions"] is True
    assert {r["code"] for r in found["regions"]} >= {"09", "15"}

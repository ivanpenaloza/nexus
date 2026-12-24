import numpy as np
import pandas as pd
import pytest

from nexus_kpi import evaluate, geo
from nexus_kpi.places import HEXAGON_METRES, MOST_RECORDS, Places

COLUMNS = {
    "prediction": "score",
    "target": "defaulted",
    "latitude": "lat",
    "longitude": "lng",
    "id": "customer",
}
MEXICO = (-119.0, 14.0, -86.0, 33.0)


def around(lat, lng, rows, seed, spread=0.004):
    r = np.random.default_rng(seed)
    target = r.integers(0, 2, rows)
    return pd.DataFrame(
        {
            "customer": [f"C{seed}-{i}" for i in range(rows)],
            "score": np.clip(0.35 + 0.3 * target + r.normal(0, 0.2, rows), 0, 1),
            "defaulted": target,
            "lat": lat + r.uniform(-spread, spread, rows),
            "lng": lng + r.uniform(-spread, spread, rows),
        }
    )


@pytest.fixture(scope="module")
def frame():
    """200 records in the centre of Durango, 12 in Chilpancingo and 3 in Tepic."""
    parts = [around(24.02, -104.66, 200, 1), around(17.55, -99.50, 12, 2)]
    return pd.concat([*parts, around(21.50, -104.89, 3, 3)], ignore_index=True)


@pytest.fixture(scope="module")
def places(frame):
    return Places(frame, "binary", COLUMNS)


@pytest.mark.parametrize(
    ("lat", "lng", "name"),
    [
        (19.4326, -99.1332, "Cuauhtémoc"),
        (25.6714, -100.3094, "Monterrey"),
        (17.9869, -92.9303, "Centro"),
        (20.9674, -89.6237, "Mérida"),
        (40.4168, -3.7038, None),  # Madrid
    ],
)
def test_a_position_belongs_to_its_municipality(lat, lng, name):
    [code] = geo.municipality_codes(np.array([lng]), np.array([lat]))
    assert geo.names().get(code) == name


def test_every_state_has_its_shape_and_its_municipalities():
    codes = [f["properties"]["code"] for f in geo.states()["features"]]
    assert codes == [f"{n:02d}" for n in range(1, 33)]
    assert len(geo.names()) == 2478
    guerrero = geo.municipalities("12")
    assert len(guerrero["features"]) == 85
    ring = guerrero["outline"]["geometry"]["coordinates"][0][0]
    assert ring[0] == ring[-1]
    with pytest.raises(KeyError):
        geo.municipalities("33")


def test_municipalities_get_kpis_only_with_enough_cases(places):
    [durango] = places.municipalities("10")
    assert (durango["code"], durango["rows"], durango["few"]) == ("10005", 200, False)
    assert durango["kpis"]["ks"] > 0.3
    [chilpancingo] = places.municipalities("12")
    assert chilpancingo["few"] and chilpancingo["kpis"]["ks"] is None
    assert chilpancingo["average_score"] is not None
    assert places.municipalities("18") == []  # three records could give away a customer


def test_states_come_from_the_positions_when_there_is_no_state_column(frame):
    regions = evaluate(frame, "binary", COLUMNS)["regions"]
    assert [(r["code"], r["rows"]) for r in regions] == [("10", 200), ("12", 12)]


@pytest.mark.parametrize("level", range(len(HEXAGON_METRES)))
def test_hexagons_never_show_fewer_than_five_records(places, level):
    found = places.hexagons(MEXICO, level)
    assert found and min(h["rows"] for h in found) >= 5
    assert sum(h["rows"] for h in found) <= 212


def test_a_record_is_inside_the_hexagon_that_counts_it(places):
    size = HEXAGON_METRES[0]
    biggest = places.hexagons(MEXICO, 0)[0]
    metres = np.hypot((biggest["lng"] + 104.66) * 111_320, (biggest["lat"] - 24.02) * 121_900)
    assert biggest["municipality"] == "10005"
    assert biggest["rows"] > 100 and metres < size * 1.1


def test_a_drawn_area_and_a_group_of_states(places):
    square = [(-104.7, 23.98), (-104.62, 23.98), (-104.62, 24.06), (-104.7, 24.06)]
    assert places.area(polygon=square)["rows"] == 200
    assert places.area(states=["10", "12"])["rows"] == 212
    assert places.area(states=["18"]) is None
    assert places.area(polygon=[(0, 0), (1, 0), (1, 1)]) is None


def test_single_records_need_a_small_enough_view(places):
    found = places.records((-105, 23, -104, 25))
    assert found["total"] == len(found["records"]) == 200
    assert found["records"][0]["id"].startswith("C1-")
    many = Places(around(24.02, -104.66, MOST_RECORDS + 1, 4), "binary", COLUMNS)
    assert many.records(MEXICO) == {"total": MOST_RECORDS + 1, "records": []}


def test_records_without_a_position_are_left_out(frame):
    broken = frame.astype({"lat": object})
    broken.loc[0, "lat"] = "unknown"
    broken.loc[1, "lat"] = 999
    assert Places(broken, "binary", COLUMNS).municipalities("10")[0]["rows"] == 198


def test_without_positions_only_states_can_be_measured(frame):
    data = frame.assign(state="10")
    columns = {"prediction": "score", "target": "defaulted", "region": "state"}
    places = Places(data, "binary", columns)
    assert places.area(states=["10"])["rows"] == 215
    assert places.municipalities("10") == places.hexagons(MEXICO, 0) == []
    assert places.area(polygon=[(-105, 23), (-104, 23), (-104, 25)]) is None

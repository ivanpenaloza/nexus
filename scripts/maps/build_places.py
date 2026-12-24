"""Makes kpi/nexus_kpi/data/places.json.gz: the borders of the states and municipalities.

Only needed when INEGI changes them (once a year). Run it from the repository root:

    uv run --with numpy --with shapely scripts/maps/build_places.py FOLDER

FOLDER keeps the downloads, one file per state. Source: INEGI, Marco Geoestadístico,
free to use with credit. Neighbours keep sharing one line after the simplification.
"""

import gzip
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import shape

SOURCE = "https://gaia.inegi.org.mx/wscatgeo/v2/geo/mgem/{state}"
OUT = Path("kpi/nexus_kpi/data/places.json.gz")
STEP = 10_000  # borders are whole numbers of 1/10,000 of a degree, about 11 metres
FINE, COARSE = 0.0008, 0.004  # degrees a line may move: about 90 and 450 metres


def features(folder: Path) -> list[dict]:
    found = []
    for state in (f"{n:02d}" for n in range(1, 33)):
        file = folder / f"{state}.json"
        if not file.exists():
            with urllib.request.urlopen(SOURCE.format(state=state), timeout=300) as answer:
                file.write_bytes(answer.read())
        found += json.loads(file.read_text())["features"]
    return found


def packed(geometry) -> list[list[list[int]]]:
    """Polygons of rings; a ring is x, y and then the steps to each next point."""
    polygons = []
    for polygon in shapely.get_parts(geometry):
        if polygon.geom_type != "Polygon":
            continue
        rings = []
        for line in (polygon.exterior, *polygon.interiors):
            points = np.round(np.array(line.coords)[:-1] * STEP).astype(int)
            points = points[np.any(points != np.roll(points, 1, axis=0), axis=1)]
            if len(points) >= 3:
                steps = np.diff(points, axis=0, prepend=[[0, 0]])
                rings.append(steps.ravel().tolist())
        if rings:
            polygons.append(rings)
    return polygons


def main(folder: Path) -> None:
    rows = features(folder)
    codes = [r["properties"]["cve_ent"] + r["properties"]["cve_mun"] for r in rows]
    shapes = np.array([shape(r["geometry"]) for r in rows], dtype=object)
    wrong = ~shapely.is_valid(shapes)
    shapes[wrong] = shapely.buffer(shapes[wrong], 0)
    shapes = shapely.coverage_clean(shapes, gap_width=1e-4)

    states = sorted({code[:2] for code in codes})
    whole = {}
    for name, tolerance in (("fine", FINE), ("coarse", COARSE)):
        simple = shapely.coverage_simplify(shapes, tolerance)
        whole[name] = (
            simple,
            [
                shapely.coverage_union_all(simple[[c.startswith(state) for c in codes]])
                for state in states
            ],
        )
    fine, outlines = whole["fine"]
    data = {
        "source": "INEGI, Marco Geoestadístico, December 2025, simplified",
        "states": {
            state: {"coarse": packed(whole["coarse"][1][i]), "fine": packed(outlines[i])}
            for i, state in enumerate(states)
        },
        "municipalities": {
            code: {"name": row["properties"]["nomgeo"], "shape": packed(fine[i])}
            for i, (code, row) in enumerate(zip(codes, rows, strict=True))
        },
    }
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_bytes(gzip.compress(text, 9, mtime=0))
    print(f"{len(codes)} municipalities, {OUT.stat().st_size / 1e6:.1f} MB in {OUT}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))

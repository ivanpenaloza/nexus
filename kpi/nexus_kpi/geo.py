"""Places of Mexico: the borders, and which place a position belongs to."""

import gzip
import json
from collections.abc import Iterable
from functools import lru_cache
from importlib.resources import files

import numpy as np

STEP = 10_000  # the file keeps whole numbers of 1/10,000 of a degree
Rings = list[np.ndarray]  # each an array of (longitude, latitude); holes are rings too


@lru_cache(maxsize=1)
def _file() -> dict:
    content = files("nexus_kpi").joinpath("data/places.json.gz").read_bytes()
    return json.loads(gzip.decompress(content))


def _polygons(packed: list) -> list[Rings]:
    return [
        [np.cumsum(np.array(ring).reshape(-1, 2), axis=0) / STEP for ring in polygon]
        for polygon in packed
    ]


def _geometry(packed: list) -> dict:
    """The same shape as GeoJSON, whose rings end where they begin."""
    return {
        "type": "MultiPolygon",
        "coordinates": [
            [np.round([*ring, ring[0]], 4).tolist() for ring in polygon]
            for polygon in _polygons(packed)
        ],
    }


def _feature(code: str, geometry: dict, **properties) -> dict:
    return {
        "type": "Feature",
        "id": int(code),
        "properties": {"code": code, **properties},
        "geometry": geometry,
    }


@lru_cache(maxsize=1)
def states() -> dict:
    """The 32 states as GeoJSON, light enough to draw the whole country."""
    found = _file()["states"].items()
    return {
        "type": "FeatureCollection",
        "features": [_feature(code, _geometry(shape["coarse"])) for code, shape in found],
    }


@lru_cache(maxsize=4)
def municipalities(state: str) -> dict:
    """The municipalities of a state as GeoJSON, and the state's own exact border."""
    data = _file()
    if state not in data["states"]:
        raise KeyError(state)
    return {
        "type": "FeatureCollection",
        "features": [
            _feature(code, _geometry(item["shape"]), name=item["name"])
            for code, item in data["municipalities"].items()
            if code.startswith(state)
        ],
        "outline": _feature(state, _geometry(data["states"][state]["fine"])),
    }


@lru_cache(maxsize=1)
def names() -> dict[str, str]:
    """The name of every municipality by its five-digit code."""
    return {code: item["name"] for code, item in _file()["municipalities"].items()}


@lru_cache(maxsize=1)
def _index() -> list[tuple[str, np.ndarray, list[Rings]]]:
    index = []
    for code, item in _file()["municipalities"].items():
        polygons = _polygons(item["shape"])
        corners = np.concatenate([polygon[0] for polygon in polygons])
        index.append((code, np.array([*corners.min(axis=0), *corners.max(axis=0)]), polygons))
    return index


def inside(rings: Iterable[np.ndarray], lng: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """Which positions are inside a polygon: a line from them crosses its rings an odd time."""
    result = np.zeros(len(lng), dtype=bool)
    for ring in rings:
        ahead = np.roll(ring, -1, axis=0)
        for (x1, y1), (x2, y2) in zip(ring, ahead, strict=True):
            if y1 == y2:
                continue
            between = (lat >= min(y1, y2)) & (lat < max(y1, y2))
            if between.any():
                result ^= between & (lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1)
    return result


def municipality_codes(lng: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """The five-digit code of the municipality of each position; empty outside Mexico."""
    codes = np.full(len(lng), "", dtype="U5")
    order = np.argsort(lng, kind="stable")  # each municipality then looks at one slice only
    x, y = lng[order], lat[order]
    for code, (west, south, east, north), polygons in _index():
        first, last = np.searchsorted(x, west), np.searchsorted(x, east, side="right")
        here = order[first:last][(y[first:last] >= south) & (y[first:last] <= north)]
        here = here[codes[here] == ""]
        if len(here):
            within = np.zeros(len(here), dtype=bool)
            for rings in polygons:
                within |= inside(rings, lng[here], lat[here])
            codes[here[within]] = code
    return codes

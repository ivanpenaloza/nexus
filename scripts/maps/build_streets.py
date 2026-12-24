"""Makes portal/public/maps/streets.pmtiles: our own copy of OpenStreetMap.

The whole country down to the main roads, and every street of one main city per state.
Run it with scripts/maps.sh. It reads only the parts it needs of the free daily file from
Protomaps, so the portal never has to call an outside map server.
"""

import gzip
import json
import math
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

from pmtiles.tile import deserialize_directory, deserialize_header, find_tile, zxy_to_tileid
from pmtiles.writer import write

BUILDS = "https://build.protomaps.com/{day:%Y%m%d}.pmtiles"
COUNTRY = (-118.6, 14.3, -86.5, 32.9)  # west, south, east, north
COUNTRY_ZOOM = 9
STREET_ZOOM = 15
# Latitude, longitude and half the width in degrees of the area with every street.
CITIES = [
    (21.88, -102.29, 0.08), (32.62, -115.45, 0.08), (24.11, -110.31, 0.05),
    (19.82, -90.51, 0.05), (25.43, -101.00, 0.08), (19.24, -103.73, 0.06),
    (16.75, -93.12, 0.07), (28.64, -106.08, 0.08), (19.40, -99.15, 0.14),
    (24.02, -104.66, 0.07), (21.12, -101.68, 0.09), (17.55, -99.50, 0.06),
    (20.10, -98.76, 0.08), (20.67, -103.35, 0.12), (19.60, -99.05, 0.12),
    (19.70, -101.19, 0.08), (18.93, -99.23, 0.07), (21.50, -104.89, 0.06),
    (25.68, -100.32, 0.12), (17.06, -96.72, 0.07), (19.04, -98.21, 0.10),
    (20.59, -100.40, 0.08), (21.13, -86.88, 0.05), (22.15, -100.98, 0.08),
    (24.80, -107.39, 0.08), (29.08, -110.96, 0.08), (17.98, -92.94, 0.07),
    (26.05, -98.29, 0.06), (19.32, -98.24, 0.06), (19.54, -96.92, 0.07),
    (20.97, -89.62, 0.08), (22.77, -102.58, 0.06),
]  # fmt: skip
JOIN = 60_000  # bytes between two tiles that are cheaper to read than to skip
LARGEST = 12_000_000


def tiles_of(area, zoom):
    west, south, east, north = area
    n = 2**zoom

    def row(lat):
        return int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)

    for x in range(int((west + 180) / 360 * n), int((east + 180) / 360 * n) + 1):
        for y in range(row(north), row(south) + 1):
            yield zxy_to_tileid(zoom, x, y)


def wanted() -> set[int]:
    ids = {t for zoom in range(COUNTRY_ZOOM + 1) for t in tiles_of(COUNTRY, zoom)}
    for lat, lng, half in CITIES:
        for zoom in range(COUNTRY_ZOOM + 1, STREET_ZOOM + 1):
            # A little more around the city when it is seen from farther away.
            reach = half + 0.35 / 2 ** (zoom - COUNTRY_ZOOM)
            ids.update(tiles_of((lng - reach, lat - reach, lng + reach, lat + reach), zoom))
    return ids


class Source:
    """Reads parts of one file on the internet."""

    def __init__(self, url: str) -> None:
        self.url = url

    def read(self, start: int, length: int) -> bytes:
        for attempt in range(4):
            headers = {"Range": f"bytes={start}-{start + length - 1}", "User-Agent": "maps/1.0"}
            try:
                request = urllib.request.Request(self.url, headers=headers)
                with urllib.request.urlopen(request, timeout=60) as answer:
                    if answer.status != 206:
                        raise OSError("the server does not send parts of the file")
                    content = answer.read()
                if len(content) == length:
                    return content
                problem = OSError("the answer was cut short")
            except urllib.error.HTTPError as why:
                if why.code == 404:
                    raise
                problem = why
            except OSError as why:
                problem = why
            time.sleep(2 * (attempt + 1))
        raise problem


def newest() -> tuple[Source, dict]:
    today = datetime.now(UTC).date()
    for back in range(7):
        source = Source(BUILDS.format(day=today - timedelta(days=back)))
        try:
            return source, deserialize_header(source.read(0, 127))
        except urllib.error.HTTPError:
            continue
    raise SystemExit("No map file of the last seven days was found.")


def locate(source: Source, header: dict, ids: set[int]) -> list[tuple[int, int, int]]:
    """Where each tile is in the file: (start, length, tile)."""
    root = deserialize_directory(source.read(header["root_offset"], header["root_length"]))
    found, leaves = [], {}
    for tile in ids:
        entry = find_tile(root, tile)
        if entry is None:
            continue
        if entry.run_length:
            found.append((entry.offset, entry.length, tile))
        else:
            leaves.setdefault((entry.offset, entry.length), []).append(tile)

    def leaf(place):
        start = header["leaf_directory_offset"] + place[0]
        return place, deserialize_directory(source.read(start, place[1]))

    with ThreadPoolExecutor(5) as pool:
        for place, directory in pool.map(leaf, leaves):
            for tile in leaves[place]:
                entry = find_tile(directory, tile)
                if entry is not None and entry.run_length:
                    found.append((entry.offset, entry.length, tile))
    return sorted(found)


def joined(found):
    """Tiles that are close in the file are read together."""
    runs = []
    for start, length, tile in found:
        end = start + length
        if runs and start - runs[-1][1] < JOIN and end - runs[-1][0] < LARGEST:
            runs[-1][1] = max(runs[-1][1], end)
            runs[-1][2].append((start, length, tile))
        else:
            runs.append([start, end, [(start, length, tile)]])
    return runs


def main(out: Path) -> None:
    source, header = newest()
    print(f"Reading {source.url}", flush=True)
    runs = joined(locate(source, header, wanted()))
    total = sum(end - start for start, end, _ in runs)
    print(f"{total / 1e6:.0f} MB in {len(runs)} parts", flush=True)

    def load(run):
        start, end, parts = run
        content = source.read(header["tile_data_offset"] + start, end - start)
        return [(tile, content[at - start : at - start + size]) for at, size, tile in parts]

    tiles = {}
    with ThreadPoolExecutor(5) as pool:
        for part in pool.map(load, runs):
            tiles.update(part)

    about = json.loads(_metadata(source, header))
    west, south, east, north = (round(v * 1e7) for v in COUNTRY)
    out.parent.mkdir(parents=True, exist_ok=True)
    unfinished = out.with_suffix(".part")
    with write(str(unfinished)) as writer:
        for tile in sorted(tiles):
            writer.write_tile(tile, tiles[tile])
        writer.finalize(
            {
                "tile_type": header["tile_type"],
                "tile_compression": header["tile_compression"],
                "min_lon_e7": west,
                "min_lat_e7": south,
                "max_lon_e7": east,
                "max_lat_e7": north,
                "center_zoom": 5,
                "center_lon_e7": (west + east) // 2,
                "center_lat_e7": (south + north) // 2,
            },
            about,
        )
    unfinished.replace(out)
    print(f"{len(tiles):,} tiles, {out.stat().st_size / 1e6:.0f} MB in {out}")


def _metadata(source: Source, header: dict) -> bytes:
    content = source.read(header["metadata_offset"], header["metadata_length"])
    return gzip.decompress(content) if content[:2] == b"\x1f\x8b" else content


if __name__ == "__main__":
    main(Path(sys.argv[1]))

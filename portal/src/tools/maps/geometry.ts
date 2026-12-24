import type { Position } from '../../api/types';

export type Bounds = [west: number, south: number, east: number, north: number];
type Area = GeoJSON.Polygon | GeoJSON.MultiPolygon;

export const MEXICO: Bounds = [-117.3, 14.4, -86.6, 32.8];
const EARTH = 6378137;

const polygonsOf = (geometry: Area) =>
  geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;

export function boundsOf(geometries: Area[]): Bounds {
  const bounds: Bounds = [180, 90, -180, -90];
  for (const geometry of geometries) {
    for (const [outer] of polygonsOf(geometry)) {
      for (const [lng, lat] of outer) {
        bounds[0] = Math.min(bounds[0], lng);
        bounds[1] = Math.min(bounds[1], lat);
        bounds[2] = Math.max(bounds[2], lng);
        bounds[3] = Math.max(bounds[3], lat);
      }
    }
  }
  return bounds;
}

function crosses(ring: GeoJSON.Position[], [lng, lat]: Position): boolean {
  let isInside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[j];
    if (y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) {
      isInside = !isInside;
    }
  }
  return isInside;
}

export const contains = (geometry: Area, point: Position) =>
  polygonsOf(geometry).some((rings) => rings.filter((ring) => crosses(ring, point)).length % 2);

/** The middle of the largest part of a shape, where its letter goes. */
export function middleOf(geometry: Area): Position {
  let best: { size: number; at: Position } = { size: -1, at: [0, 0] };
  for (const [ring] of polygonsOf(geometry)) {
    const [x0, y0] = ring[0]; // measured from a corner, so that small shapes keep precision
    let [twice, x, y] = [0, 0, 0];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay, bx, by] = [ring[j][0] - x0, ring[j][1] - y0, ring[i][0] - x0, ring[i][1] - y0];
      const cross = ax * by - bx * ay;
      twice += cross;
      x += (ax + bx) * cross;
      y += (ay + by) * cross;
    }
    if (twice && Math.abs(twice) > best.size) {
      best = { size: Math.abs(twice), at: [x0 + x / (3 * twice), y0 + y / (3 * twice)] };
    }
  }
  return best.at;
}

export const polygonOf = (corners: Position[]): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [[...corners, corners[0]]],
});

const toMetres = ([lng, lat]: Position): Position => [
  (lng * Math.PI * EARTH) / 180,
  Math.asinh(Math.tan((lat * Math.PI) / 180)) * EARTH,
];
const toDegrees = ([x, y]: Position): Position => [
  (x / EARTH) * (180 / Math.PI),
  Math.atan(Math.sinh(y / EARTH)) * (180 / Math.PI),
];

/** Corners at the same distance on the flat map, the first one straight up. */
function around(centre: Position, metres: number, count: number): Position[] {
  const [x, y] = toMetres(centre);
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 2 * Math.PI;
    return toDegrees([x + metres * Math.sin(angle), y + metres * Math.cos(angle)]);
  });
}

export const hexagonAt = (centre: Position, metres: number) => polygonOf(around(centre, metres, 6));

export function circleAt(centre: Position, edge: Position): Position[] {
  const [a, b] = [toMetres(centre), toMetres(edge)];
  return around(centre, Math.hypot(a[0] - b[0], a[1] - b[1]), 48);
}

/** At most `most` corners of a line drawn by hand, evenly picked, in 1/100,000 of a degree. */
export function thinned(corners: Position[], most: number): Position[] {
  const every = Math.max(1, corners.length / most);
  const count = Math.min(corners.length, most);
  return Array.from({ length: count }, (_, i) => corners[Math.floor(i * every)]).map(
    ([lng, lat]): Position => [Number(lng.toFixed(5)), Number(lat.toFixed(5))]
  );
}

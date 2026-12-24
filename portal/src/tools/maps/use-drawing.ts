import { useEffect, useRef, useState } from 'react';

import { circleAt, thinned } from './geometry';

import type { Map, MapMouseEvent, MapTouchEvent } from 'maplibre-gl';
import type { Position } from '../../api/types';

export type Pen = 'move' | 'states' | 'corners' | 'freehand' | 'circle';
type Pointer = MapMouseEvent | MapTouchEvent;

const NEAR = 12; // pixels to the first corner that close the area
const STEP = 5; // pixels between two points drawn by hand
export const MOST_CORNERS = 200;

const at = (event: Pointer): Position => [event.lngLat.lng, event.lngLat.lat];

/** Draws an area on the map with corners, by hand or as a circle. */
export function useDrawing(
  map: Map | undefined,
  pen: Pen,
  onDone: (corners: Position[]) => void
): Position[] {
  const [line, setLine] = useState<Position[]>([]);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (!map || pen === 'move' || pen === 'states') return undefined;
    let corners: Position[] = [];
    const show = (next: Position[]) => {
      corners = next;
      setLine(next);
    };
    const finish = () => {
      const drawn = thinned(corners, MOST_CORNERS);
      show([]);
      if (drawn.length >= 3) done.current(drawn);
    };
    const distance = (event: Pointer, [lng, lat]: Position) => {
      const point = map.project([lng, lat]);
      return Math.hypot(point.x - event.point.x, point.y - event.point.y);
    };
    map.getCanvas().style.cursor = 'crosshair';

    if (pen === 'corners') {
      const handleClick = (event: MapMouseEvent) => {
        if (corners.length >= 3 && distance(event, corners[0]) < NEAR) finish();
        else if (!corners.length || distance(event, corners[corners.length - 1]) > 2) {
          show([...corners, at(event)]);
        }
      };
      const handleMove = (event: MapMouseEvent) => {
        if (corners.length) setLine([...corners, at(event)]);
      };
      const handleKey = (event: KeyboardEvent) => {
        if (event.key === 'Enter') finish();
        if (event.key === 'Escape') show([]);
      };
      map.doubleClickZoom.disable();
      map.on('click', handleClick);
      map.on('mousemove', handleMove);
      map.on('dblclick', finish);
      window.addEventListener('keydown', handleKey);
      return () => {
        setLine([]);
        map.doubleClickZoom.enable();
        map.off('click', handleClick);
        map.off('mousemove', handleMove);
        map.off('dblclick', finish);
        window.removeEventListener('keydown', handleKey);
      };
    }

    let start: Position | undefined;
    const handleDown = (event: Pointer) => {
      event.preventDefault(); // the map stays still while the pen is down
      start = at(event);
      show([start]);
    };
    const handleMove = (event: Pointer) => {
      if (!start) return;
      if (pen === 'circle') {
        if (distance(event, start) > NEAR) show(circleAt(start, at(event)));
      } else if (distance(event, corners[corners.length - 1]) > STEP) {
        show([...corners, at(event)]);
      }
    };
    const handleUp = () => {
      if (start) finish();
      start = undefined;
    };
    map.on('mousedown', handleDown);
    map.on('touchstart', handleDown);
    map.on('mousemove', handleMove);
    map.on('touchmove', handleMove);
    map.on('mouseup', handleUp);
    map.on('touchend', handleUp);
    return () => {
      setLine([]);
      map.off('mousedown', handleDown);
      map.off('touchstart', handleDown);
      map.off('mousemove', handleMove);
      map.off('touchmove', handleMove);
      map.off('mouseup', handleUp);
      map.off('touchend', handleUp);
    };
  }, [map, pen]);

  return line;
}

/** Lets people drag the corners of a finished area. */
export function useCornerDrag(
  map: Map | undefined,
  layer: string,
  corners: Position[] | undefined,
  onMove: (corners: Position[]) => void
) {
  const latest = useRef({ corners, onMove });
  useEffect(() => {
    latest.current = { corners, onMove };
  });
  useEffect(() => {
    if (!map) return undefined;
    let dragged: number | undefined;
    const handleDown = (event: MapMouseEvent) => {
      if (!map.getLayer(layer)) return;
      const [corner] = map.queryRenderedFeatures(event.point, { layers: [layer] });
      if (!corner) return;
      event.preventDefault();
      dragged = Number(corner.properties.index);
    };
    const handleMove = (event: MapMouseEvent) => {
      const { corners: now, onMove: move } = latest.current;
      if (dragged === undefined || !now) return;
      move(now.map((corner, i) => (i === dragged ? thinned([at(event)], 1)[0] : corner)));
    };
    const handleUp = () => {
      dragged = undefined;
    };
    map.on('mousedown', handleDown);
    map.on('mousemove', handleMove);
    map.on('mouseup', handleUp);
    return () => {
      map.off('mousedown', handleDown);
      map.off('mousemove', handleMove);
      map.off('mouseup', handleUp);
    };
  }, [map, layer]);
}

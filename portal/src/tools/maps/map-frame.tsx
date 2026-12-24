import { useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';

import { Loading, Problem } from '../../components/layout';
import { ApiError } from '../../api/client';

import type { Map, MapMouseEvent } from 'maplibre-gl';
import type { ReactNode } from 'react';
import type { BaseMap } from './use-base-map';

export const SMALL = '@media (max-width: 860px)';
const DARK_INK = '#E6F1F3';

/** The map with its panels on top of it; on a phone the panels go under the map. */
export function MapFrame(props: {
  base: BaseMap;
  label: string;
  isDark?: boolean;
  height?: string;
  children: ReactNode;
}) {
  const [css, theme] = useStyletron();
  const { base } = props;
  if (base.problem) return <Problem error={new ApiError(0, 'no-webgl', base.problem)} />;
  return (
    <section
      aria-label={props.label}
      className={css({
        position: 'relative',
        overflow: 'hidden',
        borderRadius: theme.borders.radius400,
        border: `1px solid ${theme.colors.borderOpaque}`,
        backgroundColor: props.isDark ? '#071F28' : theme.colors.backgroundPrimary,
        color: props.isDark ? DARK_INK : theme.colors.contentPrimary,
      })}
    >
      <div
        ref={base.container}
        className={css({
          height: props.height ?? 'clamp(560px, 76vh, 860px)',
          fontFamily: 'inherit',
          color: '#0B2A33', // of the credit line, which is always on white
          [SMALL]: { height: props.height ?? '62vh' },
        })}
      />
      {!base.map && (
        <div className={css({ position: 'absolute', left: 0, right: 0, top: '30%' })}>
          <Loading />
        </div>
      )}
      {!base.hasStreets && (
        <p
          className={css({
            position: 'absolute',
            left: '50%',
            bottom: '14px',
            transform: 'translateX(-50%)',
            margin: 0,
            padding: '8px 14px',
            borderRadius: '10px',
            fontSize: '13px',
            backgroundColor: '#FDF3DC',
            color: '#6B4700',
            [SMALL]: { position: 'static', transform: 'none', borderRadius: 0 },
          })}
        >
          The streets are not on this computer yet. Run scripts/maps.sh once to add them.
        </p>
      )}
      {props.children}
    </section>
  );
}

type Corner = { left?: string; right?: string; top?: string; bottom?: string };

export function MapPanel(props: {
  at: Corner;
  width?: string;
  isDark?: boolean;
  label?: string;
  children: ReactNode;
}) {
  const [css] = useStyletron();
  return (
    <div
      role={props.label ? 'region' : undefined}
      aria-label={props.label}
      className={css({
        position: 'absolute',
        ...props.at,
        boxSizing: 'border-box',
        width: props.width,
        maxHeight: 'calc(100% - 32px)',
        overflow: 'auto',
        padding: '16px 18px',
        borderRadius: '16px',
        backgroundColor: props.isDark ? 'rgba(4, 26, 34, .9)' : 'rgba(255, 255, 255, .96)',
        boxShadow: '0 0 0 1px rgba(0, 55, 70, .12), 0 6px 20px rgba(0, 55, 70, .16)',
        [SMALL]: {
          position: 'static',
          width: 'auto',
          maxHeight: 'none',
          borderRadius: 0,
          boxShadow: 'none',
          borderTop: `1px solid ${props.isDark ? '#24424B' : '#DAE9EE'}`,
        },
      })}
    >
      {props.children}
    </div>
  );
}

type Properties = Record<string, unknown>;

/**
 * Says what is under the pointer and tells when it is clicked. It has its own state, so that
 * moving the pointer does not draw the panels again.
 */
export function MapPointer(props: {
  map: Map | undefined;
  /** Ids of layers, the one that wins first. */
  layers: string[];
  tip: (layer: string, properties: Properties) => ReactNode;
  onPick?: (layer: string, properties: Properties) => void;
}) {
  const [css] = useStyletron();
  const { map } = props;
  const [found, setFound] = useState<{ x: number; y: number; content: ReactNode }>();
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    if (!map) return undefined;
    const under = (event: MapMouseEvent) => {
      const layers = latest.current.layers.filter((id) => map.getLayer(id));
      const features = layers.length ? map.queryRenderedFeatures(event.point, { layers }) : [];
      // Sorted by our order, because an area can cover the record that people point at.
      return features.sort((a, b) => layers.indexOf(a.layer.id) - layers.indexOf(b.layer.id))[0];
    };
    const handleMove = (event: MapMouseEvent) => {
      if (!latest.current.layers.length) return; // something else uses the pointer
      const feature = under(event);
      const content = feature && latest.current.tip(feature.layer.id, feature.properties);
      map.getCanvas().style.cursor = feature && latest.current.onPick ? 'pointer' : '';
      setFound(content ? { x: event.point.x, y: event.point.y, content } : undefined);
    };
    const handleOut = () => setFound(undefined);
    const handleClick = (event: MapMouseEvent) => {
      const feature = under(event);
      if (feature) latest.current.onPick?.(feature.layer.id, feature.properties);
    };
    map.on('mousemove', handleMove);
    map.on('mouseout', handleOut);
    map.on('movestart', handleOut);
    map.on('click', handleClick);
    return () => {
      map.off('mousemove', handleMove);
      map.off('mouseout', handleOut);
      map.off('movestart', handleOut);
      map.off('click', handleClick);
    };
  }, [map]);

  if (!found || !map) return null;
  const isLeft = found.x > map.getContainer().clientWidth - 240;
  return (
    <div
      aria-hidden
      className={css({
        position: 'absolute',
        pointerEvents: 'none',
        zIndex: 2,
        maxWidth: '230px',
        padding: '8px 12px',
        borderRadius: '10px',
        fontSize: '13px',
        lineHeight: '18px',
        color: '#ffffff',
        backgroundColor: '#003746',
        boxShadow: '0 4px 14px rgba(0, 55, 70, .3)',
      })}
      style={{
        left: found.x,
        top: found.y,
        transform: `translate(${isLeft ? 'calc(-100% - 14px)' : '14px'}, 14px)`,
      }}
    >
      {found.content}
    </div>
  );
}

type Sides = { left?: number; right?: number };

/** How far the middle of the free part of the map is from the middle of the map, in pixels. */
export function freeMiddle(map: Map, { left = 0, right = 0 }: Sides): [number, number] {
  return map.getContainer().clientWidth > 860 ? [(left - right) / 2, 0] : [0, 0];
}

/** Moves the camera, leaving room for the panels on a wide screen. */
export function fit(
  map: Map,
  bounds: [number, number, number, number],
  sides: Sides = {},
  options: { animate?: boolean; maxZoom?: number } = {}
) {
  const isWide = map.getContainer().clientWidth > 860;
  const edge = isWide ? 40 : 20;
  map.fitBounds(bounds, {
    padding: {
      top: edge,
      bottom: edge,
      left: isWide ? (sides.left ?? edge) : edge,
      right: isWide ? (sides.right ?? edge) : edge,
    },
    ...options,
  });
}

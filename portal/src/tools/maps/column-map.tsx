import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStyletron } from 'baseui';

import { useHexagons, useMunicipalityNames, useStateBorders } from '../../api/hooks';
import { formatCount } from '../../components/format';
import { boundsOf, hexagonAt, MEXICO } from './geometry';
import { MapButtons } from './map-buttons';
import { fit, freeMiddle, MapFrame, MapPanel, MapPointer } from './map-frame';
import { changeScale, formatChange } from './scale';
import { STATE_NAMES } from './states';
import { NOTHING, useBaseMap, useLayers } from './use-base-map';
import { useBusiest, viewQuery } from './use-busiest';

import type { PlaceValues } from '../../api/types';
import type { MapProps } from './map-kinds';

type Place = 'states' | 'streets';
type Height = 'gap' | 'outcome' | 'rows';
type Column = {
  key: string;
  name: string;
  rows: number;
  score: number | null;
  outcome: number | null;
  gap: number | null;
  at: [number, number];
  geometry: GeoJSON.Geometry;
};

/** From much less than predicted to much more, on a dark map. */
const GAP_COLORS = ['#4C8FE6', '#8DB8EE', '#93A4A8', '#F2A45F', '#F0701F'];
const PLAIN = '#5DB7C4';
const PANELS = { left: 390, right: 330 };
const HEXAGON_LEVEL = 2; // 2 km
const FEWEST = 20; // with fewer records, what happened is mostly chance
const CITY_REACH = 0.35; // degrees around the busiest place
const SMOOTH_TURN = 6; // degrees a second

/** Columns on a tilted map: how much more happened than the model predicted. */
export default function ColumnMap({ project, tool, view }: MapProps) {
  const [css] = useStyletron();
  const base = useBaseMap('dark');
  const { map } = base;
  const borders = useStateBorders();
  const names = useMunicipalityNames();
  const { evaluation, hasAverages, scoreUnit } = view;
  const hasPositions = evaluation?.has_positions ?? false;
  const [place, setPlace] = useState<Place>('states');
  const [wantedHeight, setHeight] = useState<Height>('gap');
  const [city, setCity] = useState<string>(); // the query for the hexagons around a city
  const [angle, setAngle] = useState({ turn: -14, tilt: 52 });
  const [isTurning, setIsTurning] = useState(false);

  const isStreets = place === 'streets' && hasPositions;
  const height = hasAverages ? wantedHeight : 'rows';
  const hexagons = useHexagons(
    project.key,
    evaluation?.id,
    isStreets ? city : undefined,
    HEXAGON_LEVEL
  );
  const findBusiest = useBusiest(project.key, evaluation?.id);

  // --- The camera -----------------------------------------------------------------------
  const showCountry = useCallback(
    (animate: boolean) => {
      if (!map) return;
      const [west, south, east, north] = MEXICO;
      const isWide = map.getContainer().clientWidth > 860;
      const camera = map.cameraForBounds([west, south, east, north], {
        padding: isWide ? { ...PANELS, top: 60, bottom: 30 } : 10,
      });
      map.easeTo({ ...camera, pitch: 52, bearing: -14, duration: animate ? 900 : 0 });
    },
    [map]
  );
  const showStreets = useCallback(
    async (code: string) => {
      const border = borders.data?.features.find((f) => f.properties.code === code);
      const found = border && (await findBusiest(code, boundsOf([border.geometry])));
      if (!found) return;
      const { lng, lat } = found;
      setCity(viewQuery([lng - CITY_REACH, lat - CITY_REACH, lng + CITY_REACH, lat + CITY_REACH]));
      setPlace('streets');
      map?.flyTo({
        center: [lng, lat],
        zoom: 11.2,
        pitch: 56,
        bearing: -14,
        offset: freeMiddle(map, PANELS),
      });
    },
    [borders.data, findBusiest, map]
  );

  const start = useRef(tool.settings.state);
  useEffect(() => {
    if (!map || !borders.data) return;
    showCountry(false);
    if (start.current) void showStreets(start.current);
    start.current = undefined;
  }, [map, borders.data, showCountry, showStreets]);

  useEffect(() => {
    if (!map) return undefined;
    const read = () =>
      setAngle({ turn: Math.round(map.getBearing()), tilt: Math.round(map.getPitch()) });
    map.on('moveend', read);
    return () => {
      map.off('moveend', read);
    };
  }, [map]);

  useEffect(() => {
    if (!map || !isTurning) return undefined;
    let frame = 0;
    let last = performance.now();
    const turn = (now: number) => {
      map.setBearing(map.getBearing() + ((now - last) / 1000) * SMOOTH_TURN);
      last = now;
      frame = requestAnimationFrame(turn);
    };
    const stop = () => setIsTurning(false);
    frame = requestAnimationFrame(turn);
    map.on('mousedown', stop);
    map.on('touchstart', stop);
    return () => {
      cancelAnimationFrame(frame);
      map.off('mousedown', stop);
      map.off('touchstart', stop);
    };
  }, [map, isTurning]);

  // --- The columns ----------------------------------------------------------------------
  const columns = useMemo((): Column[] => {
    const numbers = (values: Pick<PlaceValues, 'rows' | 'average_score' | 'average_outcome'>) => {
      const score = values.average_score ?? null;
      const outcome = values.average_outcome ?? null;
      const gap = score === null || outcome === null ? null : outcome - score;
      return { rows: values.rows, score, outcome, gap };
    };
    if (isStreets) {
      const metres = (hexagons.data?.metres ?? 0) * 0.9;
      const enough = (hexagons.data?.hexagons ?? []).filter((h) => h.rows >= FEWEST);
      return enough.map((h) => ({
        key: `${h.lng},${h.lat}`,
        name: (h.municipality && names.data?.[h.municipality]) || 'One hexagon',
        ...numbers(h),
        at: [h.lng, h.lat],
        geometry: hexagonAt([h.lng, h.lat], metres),
      }));
    }
    return (borders.data?.features ?? []).flatMap((f) => {
      const region = evaluation?.regions.find((r) => r.code === f.properties.code);
      if (!region) return [];
      const [west, south, east, north] = boundsOf([f.geometry]);
      return [
        {
          key: f.properties.code,
          name: STATE_NAMES[f.properties.code],
          ...numbers(region),
          at: [(west + east) / 2, (south + north) / 2] as [number, number],
          geometry: f.geometry,
        },
      ];
    });
  }, [isStreets, hexagons.data, names.data, borders.data, evaluation]);

  const sizeOf = useCallback(
    (values: { gap: number | null; outcome: number | null; rows: number }): number => {
      if (height === 'rows') return values.rows;
      if (height === 'outcome') return (values.outcome ?? 0) * values.rows;
      return Math.max(0, values.gap ?? 0);
    },
    [height]
  );
  // The states keep one scale for all months, so that they can be compared while they play.
  const { tallest, gaps } = useMemo(() => {
    const everywhere = isStreets
      ? columns
      : view.steps.flatMap((s) =>
          s.evaluations.flatMap((e) =>
            e.regions.map((r) => ({
              rows: r.rows,
              outcome: r.average_outcome ?? null,
              gap:
                r.average_score === null || r.average_outcome == null
                  ? null
                  : r.average_outcome - r.average_score,
            }))
          )
        );
    return {
      tallest: Math.max(1e-9, ...everywhere.map(sizeOf)),
      gaps: everywhere.map((c) => c.gap).filter((g) => g !== null),
    };
  }, [isStreets, columns, view.steps, sizeOf]);
  const scale = useMemo(
    () => (gaps.length ? changeScale(gaps, scoreUnit, false) : undefined),
    [gaps, scoreUnit]
  );
  const colorOf = useCallback(
    (gap: number | null) =>
      gap === null || !scale ? PLAIN : GAP_COLORS[scale.cuts.filter((cut) => gap >= cut).length],
    [scale]
  );

  const highest = isStreets ? 5200 : 420_000; // metres
  const data = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: columns.map((column, index) => ({
        type: 'Feature' as const,
        geometry: column.geometry,
        properties: {
          index,
          color: colorOf(column.gap),
          height: highest * (0.012 + (sizeOf(column) / tallest) * 0.988),
        },
      })),
    }),
    [columns, colorOf, sizeOf, tallest, highest]
  );
  useLayers(map, 'borders', borders.data ?? NOTHING, [
    {
      id: 'borders-line',
      type: 'line',
      paint: { 'line-color': '#8FB4BE', 'line-width': 1.2, 'line-opacity': 0.8 },
    },
  ]);
  useLayers(
    map,
    'columns',
    data,
    [
      {
        id: 'columns-body',
        type: 'fill-extrusion',
        paint: {
          'fill-extrusion-color': ['get', 'color'],
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-opacity': 0.9,
        },
      },
    ],
    true
  );

  // --- Words ----------------------------------------------------------------------------
  const isBinary = view.model.model_type === 'binary';
  const describe = (column: Column) => {
    if (height === 'rows') return formatCount(column.rows);
    if (height === 'outcome') {
      return isBinary
        ? formatCount(Math.round((column.outcome ?? 0) * column.rows))
        : view.formatScore(column.outcome);
    }
    return column.gap === null ? '' : formatChange(column.gap, scoreUnit);
  };
  const titles: Record<Height, string> = {
    gap: 'More than the model predicted',
    outcome: isBinary ? 'Most events' : 'Highest totals',
    rows: 'Most records',
  };
  const ranking = [...columns]
    .sort((a, b) => sizeOf(b) - sizeOf(a))
    .filter((c) => sizeOf(c) > 0)
    .slice(0, 6);
  const small = { fontSize: '13px', lineHeight: '18px', color: '#A9BFC5' } as const;

  const slider = (name: string, key: 'turn' | 'tilt', low: number, high: number) => (
    <label
      className={css({
        display: 'grid',
        gridTemplateColumns: '44px 1fr',
        alignItems: 'center',
        marginTop: '10px',
        ...small,
      })}
    >
      {name}
      <input
        type="range"
        min={low}
        max={high}
        value={angle[key]}
        onChange={(event) => {
          const value = Number(event.currentTarget.value);
          setAngle({ ...angle, [key]: value });
          if (key === 'turn') map?.setBearing(value);
          else map?.setPitch(value);
        }}
        className={css({ accentColor: '#7FCFDC', width: '100%', cursor: 'pointer' })}
      />
    </label>
  );

  return (
    <MapFrame base={base} isDark label={`${tool.name}: map with 3D columns`}>
      <MapPointer
        map={map}
        layers={['columns-body']}
        tip={(_, properties) => {
          const column = columns[Number(properties.index)];
          return (
            column && (
              <>
                <strong>{column.name}</strong>
                <br />
                {formatCount(column.rows)} records
                {column.gap !== null && (
                  <>
                    <br />
                    Predicted {view.formatScore(column.score)}, happened{' '}
                    {view.formatScore(column.outcome)}
                  </>
                )}
              </>
            )
          );
        }}
        onPick={(_, properties) => {
          const column = columns[Number(properties.index)];
          if (column && !isStreets && hasPositions) void showStreets(column.key);
        }}
      />

      <MapPanel at={{ left: '16px', bottom: '16px' }} width="350px" isDark label="Columns">
        <MapButtons
          isDark
          label="Columns for"
          options={[
            { id: 'states', label: 'States' },
            { id: 'streets', label: 'Streets', isDisabled: !hasPositions },
          ]}
          value={isStreets ? 'streets' : 'states'}
          onPick={(next) => {
            if (next === 'streets') void showStreets(view.chosen);
            else {
              setPlace('states');
              showCountry(true);
            }
          }}
        />
        <div className={css({ margin: '12px 0 6px', ...small })}>Height</div>
        <MapButtons
          isDark
          label="Height"
          options={[
            { id: 'gap', label: 'Over prediction', isDisabled: !hasAverages },
            { id: 'outcome', label: isBinary ? 'Events' : 'Total', isDisabled: !hasAverages },
            { id: 'rows', label: 'Records' },
          ]}
          value={height}
          onPick={setHeight}
        />
        {scale && (
          <>
            <div className={css({ margin: '12px 0 6px', ...small })}>
              Colour: what happened minus what was predicted
              {scoreUnit === 'ratio' ? ', in points' : ''}
            </div>
            <div className={css({ display: 'flex', gap: '3px' })}>
              {scale.classes.map((c, i) => (
                <div key={c.label} className={css({ flex: '1 1 0', minWidth: 0 })}>
                  <div
                    className={css({
                      height: '12px',
                      borderRadius: '3px',
                      backgroundColor: GAP_COLORS[i],
                    })}
                  />
                  <span className={css({ fontSize: '11px', lineHeight: '14px', color: '#C3D4D8' })}>
                    {c.label}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
        {slider('Turn', 'turn', -180, 180)}
        {slider('Tilt', 'tilt', 0, 70)}
        <button
          type="button"
          aria-pressed={isTurning}
          onClick={() => setIsTurning(!isTurning)}
          className={css({
            width: '100%',
            minHeight: '40px',
            marginTop: '12px',
            borderWidth: 0,
            borderRadius: '20px',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: '14px',
            fontWeight: 700,
            color: '#0B2A33',
            backgroundColor: '#7FCFDC',
            ':focus-visible': { outline: '3px solid #ffffff', outlineOffset: '2px' },
          })}
        >
          {isTurning ? 'Stop turning' : 'Turn slowly'}
        </button>
      </MapPanel>

      <MapPanel at={{ right: '56px', top: '16px' }} width="270px" isDark label="Highest columns">
        <h3 className={css({ margin: '0 0 8px', fontSize: '16px', fontWeight: 700 })}>
          {titles[height]}
        </h3>
        {ranking.length ? (
          <ol className={css({ margin: 0, padding: 0, listStyle: 'none' })}>
            {ranking.map((column) => (
              <li key={column.key}>
                <button
                  type="button"
                  onClick={() => {
                    if (isStreets) map?.flyTo({ center: column.at, zoom: 11.8 });
                    else if (hasPositions) void showStreets(column.key);
                    else if (map) fit(map, boundsOf([column.geometry as GeoJSON.Polygon]));
                  }}
                  className={css({
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '12px',
                    width: '100%',
                    padding: '7px 0',
                    borderWidth: 0,
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: 'inherit',
                    fontSize: '14px',
                    color: '#E6F1F3',
                    backgroundColor: 'transparent',
                    ':hover': { color: '#ffffff', textDecoration: 'underline' },
                    ':focus-visible': { outline: '3px solid #7FCFDC' },
                  })}
                >
                  <span>
                    <strong>{column.name}</strong>
                    <span className={css({ display: 'block', ...small })}>
                      {formatCount(column.rows)} records
                    </span>
                  </span>
                  <strong
                    className={css({
                      flex: 'none',
                      color: height === 'gap' ? '#F9B07A' : '#D3EDF1',
                      fontVariantNumeric: 'tabular-nums',
                    })}
                  >
                    {describe(column)}
                  </strong>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className={css({ margin: 0, ...small })}>
            {evaluation ? 'Nothing to show here.' : 'This version has no evaluation in this month.'}
          </p>
        )}
        {evaluation && (
          <p className={css({ margin: '8px 0 0', ...small })}>
            {isStreets
              ? `Hexagons of 2 km with ${FEWEST} records or more.`
              : hasPositions
                ? 'Click a state to see its main city.'
                : 'This file has no coordinates, so only the states are shown.'}
          </p>
        )}
      </MapPanel>
    </MapFrame>
  );
}

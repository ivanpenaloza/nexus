import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStyletron } from 'baseui';

import {
  useHexagons,
  useMunicipalities,
  useMunicipalityBorders,
  useMunicipalityNames,
  useRecords,
  useStateBorders,
} from '../../api/hooks';
import { formatCount } from '../../components/format';
import { Problem } from '../../components/layout';
import { TextLink } from '../../components/text-link';
import { useCanOpen } from '../../sharing/open-share';
import { boundsOf, contains, hexagonAt, MEXICO } from './geometry';
import { LegendItem } from './legend';
import { MapButtons } from './map-buttons';
import { fit, freeMiddle, MapFrame, MapPanel, MapPointer } from './map-frame';
import { CHOSEN_COLOR, HATCH_CSS } from './marks';
import { OUTCOME_COLOR, PlaceNumbersCard } from './place-numbers';
import { PlaceSearch } from './place-search';
import { colorOf } from './scale';
import { STATE_NAMES } from './states';
import { NOTHING, useBaseMap, useLayers } from './use-base-map';
import { useBusiest, viewQuery } from './use-busiest';
import { placeValue } from './use-map-view';

import type { Hexagon, RecordOnMap } from '../../api/types';
import type { Bounds } from './geometry';
import type { MapProps } from './map-kinds';

const LEVELS = [
  { id: 'country', label: 'Country' },
  { id: 'state', label: 'State' },
  { id: 'city', label: 'City' },
  { id: 'streets', label: 'Streets' },
] as const;
type Level = (typeof LEVELS)[number]['id'];

const STATE_ZOOM = 5.1; // the largest states fill the map a little closer than this
const CITY_ZOOM = 9.5;
const STREETS_ZOOM = 13.3;
const PANELS = { left: 370, right: 150 };
const PLAIN_HEXAGON = '#5DA3AE';
const RECORD_COLOR = '#0B5CAD';

const levelAt = (zoom: number): Level =>
  zoom < STATE_ZOOM
    ? 'country'
    : zoom < CITY_ZOOM
      ? 'state'
      : zoom < STREETS_ZOOM
        ? 'city'
        : 'streets';
/** The size of the hexagons, as the API counts them: 2 km, 1 km and 500 m. */
const hexagonLevel = (zoom: number) => (zoom < 10.8 ? 2 : zoom < STREETS_ZOOM ? 3 : 4);

/** The view with a margin, on a grid, so that small moves do not ask the API again. */
function roundedView([west, south, east, north]: Bounds): string {
  const grid = 10 ** Math.floor(Math.log10(Math.max(east - west, 0.001)));
  const down = (value: number) => Number((Math.floor(value / grid) * grid).toFixed(5));
  const up = (value: number) => Number((Math.ceil(value / grid) * grid).toFixed(5));
  return viewQuery([down(west), down(south), up(east), up(north)]);
}

type Camera = { zoom: number; state: string | undefined; bounds: Bounds };

/** From the whole country down to one record, on top of the streets of OpenStreetMap. */
export default function StreetMap({ project, tool, view }: MapProps) {
  const [css] = useStyletron();
  const canOpen = useCanOpen();
  const base = useBaseMap('light');
  const { map } = base;
  const canEdit = project.role !== 'viewer';
  const [camera, setCamera] = useState<Camera>();
  const [town, setTown] = useState<string>();
  const [awaited, setAwaited] = useState<string>(); // a municipality whose border is loading
  const [record, setRecord] = useState<RecordOnMap>();

  const level = camera ? levelAt(camera.zoom) : 'country';
  const state = level === 'country' ? undefined : camera?.state;
  const isClose = level === 'city' || level === 'streets';
  const hasPositions = view.evaluation?.has_positions ?? false;
  const mainId = view.evaluation?.id;
  const olderId = view.older?.id;

  const borders = useStateBorders();
  const names = useMunicipalityNames();
  const towns = useMunicipalityBorders(state ?? awaited?.slice(0, 2));
  const numbers = useMunicipalities(project.key, mainId, hasPositions ? state : undefined);
  const before = useMunicipalities(project.key, olderId, hasPositions ? state : undefined);
  const seen = camera && isClose && hasPositions ? roundedView(camera.bounds) : undefined;
  const size = hexagonLevel(camera?.zoom ?? 0);
  const hexagons = useHexagons(project.key, mainId, seen, size);
  const records = useRecords(
    project.key,
    mainId,
    canEdit && level === 'streets' ? seen : undefined
  );
  const findBusiest = useBusiest(project.key, mainId);

  // --- The camera -----------------------------------------------------------------------
  const opened = useRef<string>();
  useEffect(() => {
    if (!map || !borders.data) return undefined;
    const { features } = borders.data;
    const look = () => {
      const [x, y] = freeMiddle(map, PANELS);
      const { clientWidth, clientHeight } = map.getContainer();
      const { lng, lat } = map.unproject([clientWidth / 2 + x, clientHeight / 2 + y]);
      const isOver = (code: string | undefined) => {
        const border = features.find((f) => f.properties.code === code);
        if (!border || map.getZoom() >= CITY_ZOOM) return false;
        const [west, south, east, north] = boundsOf([border.geometry]);
        return lng >= west && lng <= east && lat >= south && lat <= north;
      };
      // The middle of a crooked state can fall in the next one, so the open state wins there.
      const at = isOver(opened.current)
        ? features.find((f) => f.properties.code === opened.current)
        : features.find((f) => contains(f.geometry, [lng, lat]));
      opened.current = at?.properties.code;
      // cast: toArray gives the south-west and north-east corners, which are four numbers
      const bounds = map.getBounds().toArray().flat() as Bounds;
      setCamera({ zoom: map.getZoom(), state: at?.properties.code, bounds });
    };
    look();
    map.on('moveend', look);
    return () => {
      map.off('moveend', look);
    };
  }, [map, borders.data]);

  const borderOf = (code: string) => borders.data?.features.find((f) => f.properties.code === code);
  const goTo = (code: string, options?: { animate?: boolean }) => {
    const border = borderOf(code);
    opened.current = code;
    if (map && border) fit(map, boundsOf([border.geometry]), PANELS, options);
  };
  const openPlace = (code: string) => {
    view.choose(code.slice(0, 2));
    setRecord(undefined);
    if (code.length === 2) {
      setTown(undefined);
      goTo(code);
    } else {
      setTown(code);
      setAwaited(code);
    }
  };
  useEffect(() => {
    const border = towns.data?.features.find((f) => f.properties.code === awaited);
    if (!map || !border) return;
    fit(map, boundsOf([border.geometry]), PANELS, { maxZoom: 12.5 });
    setAwaited(undefined);
  }, [map, towns.data, awaited]);

  const openStreets = async (zoom: number) => {
    const code = state ?? view.chosen;
    const border = borderOf(code);
    const hexagon = border && (await findBusiest(code, boundsOf([border.geometry])));
    if (!hexagon || !map) return;
    map.flyTo({ center: [hexagon.lng, hexagon.lat], zoom, offset: freeMiddle(map, PANELS) });
  };
  const goToLevel = (wanted: Level) => {
    setRecord(undefined);
    if (wanted === 'country' && map) fit(map, MEXICO, PANELS);
    if (wanted === 'state') goTo(state ?? view.chosen);
    if (wanted === 'city' || wanted === 'streets') {
      const zoom = wanted === 'city' ? 11.2 : 14.4;
      if (isClose && map) {
        const [x, y] = freeMiddle(map, PANELS);
        const { clientWidth, clientHeight } = map.getContainer();
        // Closer to what is in the free part of the map, not to what a panel covers.
        const around = map.unproject([clientWidth / 2 + x, clientHeight / 2 + y]);
        map.easeTo({ zoom, around });
      } else void openStreets(zoom);
    }
  };

  // Opens at the state in the address, or else at the one chosen for this map.
  const start = useRef(view.picked ?? tool.settings.state ?? undefined);
  useEffect(() => {
    if (!map || !borders.data) return;
    const border = borders.data.features.find((f) => f.properties.code === start.current);
    opened.current = start.current;
    fit(map, border ? boundsOf([border.geometry]) : MEXICO, PANELS, { animate: false });
  }, [map, borders.data]);

  // --- What is drawn --------------------------------------------------------------------
  const { rows, colorFor } = view;
  const stateData = useMemo(() => {
    if (!borders.data) return NOTHING;
    return {
      ...borders.data,
      features: borders.data.features.map((f) => {
        const row = rows.find((r) => r.code === f.properties.code);
        const isOpen = f.properties.code === state;
        return {
          ...f,
          properties: {
            ...f.properties,
            color: colorFor(row?.value ?? null) ?? '#ffffff',
            // The open state gives its place to what is inside it.
            opacity: isClose || isOpen || row?.value == null ? 0 : state ? 0.35 : 0.7,
            isFew: row?.status === 'few' && !isClose && !isOpen,
            width: isOpen ? 3.5 : 1.6,
          },
        };
      }),
    };
  }, [borders.data, rows, colorFor, state, isClose]);

  const valueOfTown = (code: string) =>
    placeValue(
      view.shown,
      view.measure,
      numbers.data?.find((n) => n.code === code),
      before.data?.find((n) => n.code === code)
    );
  const townData = (() => {
    if (!state || !towns.data || towns.data.outline.properties.code !== state) return NOTHING;
    return {
      ...towns.data,
      features: towns.data.features.map((f) => {
        const { code } = f.properties;
        const value = valueOfTown(code);
        const isKnown = numbers.data?.some((n) => n.code === code) ?? false;
        return {
          ...f,
          properties: {
            ...f.properties,
            color: colorFor(value) ?? '#ffffff',
            opacity: isClose || value === null ? 0 : 0.7,
            isFew: isKnown && value === null && !isClose,
            width: code === town ? 3 : 0.8,
            line: code === town ? CHOSEN_COLOR : '#24505C',
          },
        };
      }),
    };
  })();
  // Drawn again only when something in it changed, because the parts above are many.
  const townKey = JSON.stringify(townData.features.map((f) => f.properties));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the data
  const steadyTownData = useMemo(() => townData, [townKey]);

  const recordsOf = useCallback(
    (code: string) => rows.find((r) => r.code === code)?.rows ?? 0,
    [rows]
  );
  const { scoreScale } = view;
  const showsHexagons = isClose && hasPositions;
  const hexagonData = useMemo(() => {
    if (!showsHexagons || !hexagons.data) return NOTHING;
    const { metres, hexagons: found } = hexagons.data;
    return {
      type: 'FeatureCollection' as const,
      features: found.map((h) => ({
        type: 'Feature' as const,
        geometry: hexagonAt([h.lng, h.lat], metres * 0.97),
        properties: {
          ...h,
          color:
            scoreScale && h.average_score !== null
              ? colorOf(scoreScale, h.average_score)
              : PLAIN_HEXAGON,
        },
      })),
    };
  }, [showsHexagons, hexagons.data, scoreScale]);

  const isBinary = view.model.model_type === 'binary';
  const showsRecords = level === 'streets' && canEdit;
  const recordData = useMemo(() => {
    if (!showsRecords || !records.data) return NOTHING;
    return {
      type: 'FeatureCollection' as const,
      features: records.data.records.map((r, index) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [r.lng, r.lat] },
        properties: {
          index,
          color: isBinary && r.outcome === 1 ? OUTCOME_COLOR : RECORD_COLOR,
        },
      })),
    };
  }, [showsRecords, records.data, isBinary]);

  useLayers(map, 'states', stateData, [
    {
      id: 'states-fill',
      type: 'fill',
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'opacity'] },
    },
    {
      id: 'states-few',
      type: 'fill',
      filter: ['get', 'isFew'],
      paint: { 'fill-pattern': 'few', 'fill-opacity': 0.8 },
    },
  ]);
  useLayers(map, 'towns', steadyTownData, [
    {
      id: 'towns-fill',
      type: 'fill',
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'opacity'] },
    },
    {
      id: 'towns-few',
      type: 'fill',
      filter: ['get', 'isFew'],
      paint: { 'fill-pattern': 'few', 'fill-opacity': 0.8 },
    },
    {
      id: 'towns-line',
      type: 'line',
      paint: { 'line-color': ['get', 'line'], 'line-width': ['get', 'width'] },
    },
  ]);
  useLayers(map, 'hexagons', hexagonData, [
    {
      id: 'hexagons-fill',
      type: 'fill',
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.55, 14.5, 0.28],
      },
    },
    {
      id: 'hexagons-line',
      type: 'line',
      paint: { 'line-color': '#003746', 'line-width': 0.8, 'line-opacity': 0.7 },
    },
  ]);
  useLayers(map, 'state-lines', stateData, [
    {
      id: 'states-line',
      type: 'line',
      paint: { 'line-color': '#003746', 'line-width': ['get', 'width'] },
    },
  ]);
  useLayers(
    map,
    'records',
    recordData,
    [
      {
        id: 'records-dot',
        type: 'circle',
        paint: {
          'circle-color': ['get', 'color'],
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 4, 17, 9],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.5,
        },
      },
    ],
    true
  );

  // --- Words ----------------------------------------------------------------------------
  const townName = (code: string | null) => (code && names.data?.[code]) || 'This place';
  const openTown = town && town.slice(0, 2) === state && level !== 'country' ? town : undefined;
  const stateRow = rows.find((r) => r.code === state);
  const noEvaluation = 'This version has no evaluation in this month.';
  const focus = openTown
    ? {
        name: townName(openTown),
        value: valueOfTown(openTown),
        numbers: numbers.data?.find((n) => n.code === openTown),
        empty: !view.evaluation
          ? noEvaluation
          : hasPositions && numbers.isPending
            ? 'Counting…'
            : 'Fewer than 5 records here, so nothing is shown.',
      }
    : stateRow
      ? {
          name: stateRow.name,
          value: stateRow.value,
          numbers: view.evaluation?.regions.find((r) => r.code === state),
          empty: view.evaluation ? 'Fewer than 5 records here, so nothing is shown.' : noEvaluation,
        }
      : {
          name: 'Mexico',
          value: view.country,
          numbers: view.evaluation,
          empty: noEvaluation,
        };

  const tip = (layer: string, properties: Record<string, unknown>) => {
    if (layer === 'records-dot') {
      const found = records.data?.records[Number(properties.index)];
      return found && <strong>{found.id || 'One record'}</strong>;
    }
    if (layer === 'hexagons-fill') {
      // cast: the properties of a hexagon are the hexagon itself, with its colour
      const h = properties as unknown as Hexagon;
      return (
        <>
          <strong>{townName(h.municipality)}</strong>
          <br />
          {formatCount(h.rows)} records
          {h.average_score !== null && h.average_score !== undefined && (
            <>
              <br />
              Predicted {view.formatScore(h.average_score)}, happened{' '}
              {view.formatScore(h.average_outcome)}
            </>
          )}
        </>
      );
    }
    const code = String(properties.code);
    const row = rows.find((r) => r.code === code);
    const inTown = numbers.data?.find((n) => n.code === code);
    const text = row
      ? view.valueFor(row)
      : view.valueFor({ value: valueOfTown(code), status: inTown ? 'few' : 'absent' });
    const count = row ? row.rows : inTown?.rows;
    return (
      <>
        <strong>{row?.name ?? townName(code)}</strong>
        <br />
        {view.measure.label}: {text}
        {count ? `, ${formatCount(count)} records` : ''}
      </>
    );
  };

  const legendTitle = isClose
    ? !hasPositions
      ? view.evaluation
        ? 'This file has no coordinates'
        : 'No evaluation in this month'
      : `Average score in hexagons of ${['', '', '2 km', '1 km', '500 m'][size]}`
    : `${view.isDifference ? 'Change of ' : ''}${view.measure.label} of each ${state ? 'municipality' : 'state'}`;
  const classes = isClose ? (hasPositions ? scoreScale?.classes : undefined) : view.scale?.classes;
  const note = {
    margin: '8px 0 0',
    fontSize: '13px',
    lineHeight: '18px',
    color: '#3D5C65',
  } as const;
  const trail = {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: '13px',
    fontWeight: 600,
    color: '#00707F',
    cursor: 'pointer',
    textDecoration: 'underline',
  } as const;

  return (
    <MapFrame base={base} label={`${tool.name}: map with streets`}>
      <MapPointer
        map={map}
        layers={
          isClose ? ['records-dot', 'hexagons-fill'] : ['towns-fill', 'states-fill', 'states-few']
        }
        tip={tip}
        onPick={(layer, properties) => {
          if (layer === 'records-dot') setRecord(records.data?.records[Number(properties.index)]);
          else if (layer === 'hexagons-fill') map?.easeTo({ zoom: Math.max(map.getZoom(), 13.6) });
          else openPlace(String(properties.code));
        }}
      />

      <MapPanel at={{ left: '16px', top: '16px' }} width="320px" label="Chosen place">
        <PlaceSearch recordsOf={recordsOf} onPick={openPlace} />
        <nav aria-label="Place" className={css({ ...note, margin: '12px 0 2px' })}>
          {state ? (
            <>
              <button
                type="button"
                className={css(trail)}
                onClick={() => {
                  setTown(undefined);
                  goToLevel('country');
                }}
              >
                Mexico
              </button>
              {openTown && (
                <>
                  {' › '}
                  <button type="button" className={css(trail)} onClick={() => openPlace(state)}>
                    {STATE_NAMES[state]}
                  </button>
                </>
              )}
            </>
          ) : (
            'Click a state to open it'
          )}
        </nav>
        <h3
          className={css({
            margin: '0 0 8px',
            fontSize: '20px',
            lineHeight: '26px',
            fontWeight: 700,
          })}
        >
          {focus.name}
        </h3>
        <PlaceNumbersCard
          view={view}
          value={focus.value}
          numbers={focus.numbers}
          empty={focus.empty}
        />
        {!isClose && hasPositions && (
          <button
            type="button"
            className={css({ ...trail, marginTop: '12px', fontSize: '14px' })}
            onClick={() => void openStreets(11.2)}
          >
            Open the streets of {STATE_NAMES[state ?? view.chosen]}
          </button>
        )}
        {record && (
          <dl
            className={css({
              display: 'grid',
              gridTemplateColumns: 'auto 1fr',
              gap: '3px 12px',
              margin: '12px 0 0',
              paddingTop: '12px',
              borderTop: '1px solid #DAE9EE',
              fontSize: '13px',
            })}
          >
            {[
              ['Record', record.id || 'Without a name'],
              [
                'Predicted',
                typeof record.prediction === 'number'
                  ? view.formatScore(record.prediction)
                  : record.prediction,
              ],
              ['Happened', String(record.outcome)],
              ...Object.entries(record.details),
            ].map(([name, value]) => (
              <div key={name} className={css({ display: 'contents' })}>
                <dt className={css({ color: '#3D5C65' })}>{name}</dt>
                <dd
                  className={css({
                    margin: 0,
                    textAlign: 'right',
                    fontWeight: 600,
                    overflowWrap: 'anywhere',
                  })}
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {view.evaluation && canOpen(`/p/${project.key}/evaluations/${view.evaluation.id}`) && (
          <p className={css(note)}>
            <TextLink to={`/p/${project.key}/evaluations/${view.evaluation.id}`}>
              Open the evaluation
            </TextLink>
          </p>
        )}
      </MapPanel>

      <MapPanel at={{ right: '16px', top: '110px' }}>
        <MapButtons
          label="How close"
          isColumn
          options={LEVELS.map((l) => ({
            ...l,
            isDisabled: !hasPositions && (l.id === 'city' || l.id === 'streets'),
          }))}
          value={level}
          onPick={goToLevel}
        />
      </MapPanel>

      <MapPanel at={{ left: '16px', bottom: '16px' }} width="320px" label="Colours">
        <strong className={css({ fontSize: '13px' })}>{legendTitle}</strong>
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px 14px',
            marginTop: '8px',
            fontSize: '13px',
          })}
        >
          {classes?.map((c) => (
            <LegendItem key={c.label} background={c.color} label={c.label} />
          ))}
          {!isClose && <LegendItem background={HATCH_CSS} label="Too few" />}
          {showsRecords && isBinary && (
            <>
              <LegendItem isRound background={OUTCOME_COLOR} label="Record with the event" />
              <LegendItem isRound background={RECORD_COLOR} label="Without it" />
            </>
          )}
        </div>
        {isClose && hasPositions && (
          <p className={css(note)}>
            {level === 'city'
              ? `A hexagon has too few cases for ${view.measure.label}. Those under 5 records are hidden.`
              : canEdit
                ? records.data && !records.data.records.length && records.data.total > 0
                  ? `${formatCount(records.data.total)} records here: come closer to see each one.`
                  : 'Click a record to read it. Opening records is written in the activity log.'
                : 'Single records are only for editors and owners.'}
          </p>
        )}
        {(hexagons.error || records.error || numbers.error) && (
          <Problem error={hexagons.error ?? records.error ?? numbers.error} />
        )}
      </MapPanel>
    </MapFrame>
  );
}

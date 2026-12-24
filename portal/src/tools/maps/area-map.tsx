import { useEffect, useMemo, useRef, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Input } from 'baseui/input';

import { useAreaNumbers, useSavedAreas, useStateBorders, useToolChanges } from '../../api/hooks';
import { formatCount } from '../../components/format';
import { Problem } from '../../components/layout';
import { FONT } from './base-style';
import { boundsOf, MEXICO, middleOf, polygonOf } from './geometry';
import { MapButtons } from './map-buttons';
import { fit, MapFrame, MapPanel, MapPointer, SMALL } from './map-frame';
import { CHOSEN_FILL, Mark } from './marks';
import { misses, shownName } from './places';
import { STATE_NAMES } from './states';
import { NOTHING, useBaseMap, useLayers } from './use-base-map';
import { useCornerDrag, useDrawing } from './use-drawing';
import { placeValue } from './use-map-view';

import type { Area, AreaShape, PlaceValues } from '../../api/types';
import type { MapProps } from './map-kinds';
import type { Pen } from './use-drawing';

/** Areas are told apart by their letter; the colour only helps to find them. */
const COLORS = ['#00707F', '#B25E00', '#6A4CB5', '#0B5CAD', '#8A3A5E', '#4F6B1E'];
const letterOf = (index: number) => String.fromCharCode(65 + (index % 26));
const PANELS = { left: 40, right: 510 };
const MOST_AREAS = 20;
const EDITABLE_CORNERS = 60; // more than that was drawn by hand or as a circle

const PENS: { id: Pen; label: string; path: string }[] = [
  { id: 'move', label: 'Move', path: 'M8 1v14M1 8h14M5.5 3.5L8 1l2.5 2.5M5.5 12.5L8 15l2.5-2.5' },
  { id: 'states', label: 'States', path: 'M2 4l4-2 4 2 4-2v10l-4 2-4-2-4 2zM6 2v10M10 4v10' },
  { id: 'corners', label: 'Corners', path: 'M8 2l6 4-2 8H4L2 6z' },
  { id: 'freehand', label: 'Freehand', path: 'M2 12C4 3 6 3 7 8s3 5 7-4' },
  { id: 'circle', label: 'Circle', path: 'M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2z' },
];
const HINTS: Record<Pen, string> = {
  move: 'Drag to move the map. Click an area to open it.',
  states: 'Click the states that belong to the area.',
  corners: 'Click each corner. Click the first one, or press Enter, to finish.',
  freehand: 'Hold the button and draw around the area.',
  circle: 'Press in the middle and pull outwards.',
};

type Draft = Area & { isNew: boolean; isChanged: boolean };
const shapeOf = (area: Area): AreaShape =>
  area.states ? { states: area.states } : { polygon: area.polygon };

/** Areas that people make themselves, by joining states or drawing on the streets. */
export default function AreaMap({ project, tool, view }: MapProps) {
  const [css] = useStyletron();
  const base = useBaseMap('light');
  const { map } = base;
  const canEdit = project.role !== 'viewer';
  const { change } = useToolChanges(project.key);
  const borders = useStateBorders();
  const [pen, setPen] = useState<Pen>('move');
  const [draft, setDraft] = useState<Draft>();
  const [opened, setOpened] = useState<string>(); // the area a viewer looks at

  const saved = tool.settings.areas;
  const areas = useMemo(() => {
    if (!draft) return saved;
    return draft.isNew ? [...saved, draft] : saved.map((a) => (a.id === draft.id ? draft : a));
  }, [saved, draft]);
  const isFull = saved.length >= MOST_AREAS;
  const current = draft?.id ?? opened;

  // --- Numbers --------------------------------------------------------------------------
  const mainId = view.evaluation?.id;
  const olderId = view.older?.id;
  const main = useSavedAreas(project.key, tool, mainId);
  const older = useSavedAreas(project.key, tool, olderId);
  const isMeasured = draft?.isChanged && (draft.states?.length || draft.polygon);
  const measured = isMeasured ? shapeOf(draft) : undefined;
  const draftMain = useAreaNumbers(project.key, mainId, measured);
  const draftOlder = useAreaNumbers(project.key, olderId, measured);
  const numbersOf = (id: string) =>
    draft?.isChanged && draft.id === id
      ? { main: draftMain.data, older: draftOlder.data, isPending: draftMain.isPending }
      : {
          main: main.data?.find((a) => a.id === id)?.numbers,
          older: older.data?.find((a) => a.id === id)?.numbers,
          isPending: main.isPending,
        };

  // --- Changes --------------------------------------------------------------------------
  const store = (next: Area[], onSuccess: () => void) =>
    change.mutate({ id: tool.id, settings: { ...tool.settings, areas: next } }, { onSuccess });
  const startNew = (shape: AreaShape) => {
    const letter = letterOf(saved.length);
    setDraft({
      id: `area-${Date.now().toString(36)}`,
      name: `Area ${letter}`,
      ...shape,
      isNew: true,
      isChanged: true,
    });
  };
  const leaveDraft = () => {
    setDraft(undefined);
    setPen('move');
    change.reset();
  };
  const save = () => {
    if (!draft) return;
    const area: Area = { id: draft.id, name: draft.name.trim(), ...shapeOf(draft) };
    store(
      draft.isNew ? [...saved, area] : saved.map((a) => (a.id === area.id ? area : a)),
      leaveDraft
    );
  };
  const open = (area: Area) => {
    if (canEdit) setDraft({ ...area, isNew: false, isChanged: false });
    else setOpened(area.id);
    setPen('move');
    const geometries = geometriesOf(area);
    if (map && geometries.length) fit(map, boundsOf(geometries), PANELS, { maxZoom: 14 });
  };
  const choosePen = (next: Pen) => {
    if (next !== 'move' && draft && !(next === 'states' && draft.states)) leaveDraft();
    setPen(next);
  };
  const toggleState = (code: string) => {
    if (!draft?.states) {
      startNew({ states: [code] });
      return;
    }
    const states = draft.states.includes(code)
      ? draft.states.filter((s) => s !== code)
      : [...draft.states, code].sort();
    setDraft({ ...draft, states, isChanged: true });
  };

  const line = useDrawing(map, isFull ? 'move' : pen, (polygon) => {
    startNew({ polygon });
    setPen('move');
  });
  const handles =
    draft?.polygon && draft.polygon.length <= EDITABLE_CORNERS ? draft.polygon : undefined;
  useCornerDrag(map, 'handles-dot', handles, (polygon) =>
    setDraft((d) =>
      d?.polygon ? { id: d.id, name: d.name, isNew: d.isNew, polygon, isChanged: true } : d
    )
  );

  // --- What is drawn --------------------------------------------------------------------
  const geometriesOf = (area: Area) =>
    area.polygon
      ? [polygonOf(area.polygon)]
      : (borders.data?.features ?? [])
          .filter((f) => area.states.includes(f.properties.code))
          .map((f) => f.geometry);

  const start = useRef(tool.settings);
  useEffect(() => {
    if (!map || !borders.data) return;
    const { state } = start.current;
    const border = borders.data.features.find((f) => f.properties.code === state);
    const bounds = border ? boundsOf([border.geometry]) : MEXICO;
    fit(map, bounds, PANELS, { animate: false });
  }, [map, borders.data]);

  const stateData = useMemo(() => borders.data ?? NOTHING, [borders.data]);
  const areaData = (() => {
    const features = areas.flatMap((area, index) =>
      geometriesOf(area).map((geometry) => ({
        type: 'Feature' as const,
        geometry,
        properties: {
          id: area.id,
          color: COLORS[index % COLORS.length],
          opacity: area.id === current ? 0.5 : 0.3,
          width: area.id === current ? 3.5 : 2,
        },
      }))
    );
    return { type: 'FeatureCollection' as const, features };
  })();
  const letterData = {
    type: 'FeatureCollection' as const,
    features: areas.flatMap((area, index) => {
      const geometries = geometriesOf(area);
      if (!geometries.length) return [];
      const points = geometries.map(middleOf);
      const middle = [0, 1].map((i) => points.reduce((sum, p) => sum + p[i], 0) / points.length);
      return [
        {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: middle },
          properties: { letter: letterOf(index), color: COLORS[index % COLORS.length] },
        },
      ];
    }),
  };
  const sketch = {
    type: 'FeatureCollection' as const,
    features: line.length
      ? [
          {
            type: 'Feature' as const,
            geometry: { type: 'LineString' as const, coordinates: [...line, line[0]] },
            properties: {},
          },
        ]
      : [],
  };
  const handleData = {
    type: 'FeatureCollection' as const,
    features: (canEdit && pen === 'move' && handles ? handles : []).map((corner, index) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: corner },
      properties: { index },
    })),
  };
  // The areas are few, but their states are heavy: they go to the map only when they change.
  const areaKey = JSON.stringify([areas, current, Boolean(borders.data)]);
  /* eslint-disable react-hooks/exhaustive-deps -- the keys stand for the data */
  const steadyAreas = useMemo(() => areaData, [areaKey]);
  const steadyLetters = useMemo(() => letterData, [areaKey]);
  const steadySketch = useMemo(() => sketch, [line]);
  const steadyHandles = useMemo(() => handleData, [JSON.stringify(handleData)]);
  /* eslint-enable react-hooks/exhaustive-deps */

  useLayers(map, 'states', stateData, [
    // Without colour, so that a click anywhere in a state finds it.
    { id: 'states-fill', type: 'fill', paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.01 } },
    {
      id: 'states-line',
      type: 'line',
      paint: { 'line-color': '#003746', 'line-width': 1.4, 'line-opacity': 0.8 },
    },
  ]);
  useLayers(map, 'areas', steadyAreas, [
    {
      id: 'areas-fill',
      type: 'fill',
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'opacity'] },
    },
    {
      id: 'areas-line',
      type: 'line',
      paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'] },
    },
  ]);
  useLayers(
    map,
    'letters',
    steadyLetters,
    [
      {
        id: 'letters-dot',
        type: 'circle',
        paint: {
          'circle-radius': 14,
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2.5,
        },
      },
      {
        id: 'letters-text',
        type: 'symbol',
        layout: {
          'text-field': ['get', 'letter'],
          'text-font': FONT,
          'text-size': 15,
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: { 'text-color': '#ffffff' },
      },
    ],
    true
  );
  useLayers(
    map,
    'sketch',
    steadySketch,
    [
      {
        id: 'sketch-line',
        type: 'line',
        paint: { 'line-color': '#0B5CAD', 'line-width': 3, 'line-dasharray': [2, 1.2] },
      },
    ],
    true
  );
  useLayers(
    map,
    'handles',
    steadyHandles,
    [
      {
        id: 'handles-dot',
        type: 'circle',
        paint: {
          'circle-radius': 7,
          'circle-color': '#ffffff',
          'circle-stroke-color': '#003746',
          'circle-stroke-width': 3,
        },
      },
    ],
    true
  );

  // --- The table ------------------------------------------------------------------------
  const { measure, limit } = view;
  const cell = {
    padding: '9px 6px',
    borderBottom: '1px solid #DAE9EE',
    textAlign: 'right',
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  } as const;
  const hiddenOnPhones = { [SMALL]: { display: 'none' } };
  const first = { ...cell, textAlign: 'left', whiteSpace: 'normal' } as const;
  const badge = (index: number, letter: string) => (
    <span
      aria-hidden
      className={css({
        display: 'inline-flex',
        flex: 'none',
        alignItems: 'center',
        justifyContent: 'center',
        width: '24px',
        height: '24px',
        borderRadius: '7px',
        fontSize: '13px',
        fontWeight: 700,
        color: '#ffffff',
        backgroundColor: index < 0 ? '#6E858D' : COLORS[index % COLORS.length],
      })}
    >
      {letter}
    </span>
  );
  const cells = (numbers: PlaceValues | null | undefined, value: number | null, empty: string) => {
    if (!numbers) {
      return (
        <td colSpan={view.hasAverages ? 4 : 2} className={css({ ...cell, color: '#3D5C65' })}>
          {empty}
        </td>
      );
    }
    const isMissing = value !== null && limit !== undefined && misses(value, limit);
    return (
      <>
        <td className={css(cell)}>{formatCount(numbers.rows)}</td>
        {view.hasAverages && (
          <>
            <td className={css({ ...cell, ...hiddenOnPhones })}>
              {view.formatScore(numbers.average_score)}
            </td>
            <td className={css({ ...cell, ...hiddenOnPhones })}>
              {view.formatScore(numbers.average_outcome)}
            </td>
          </>
        )}
        <td className={css({ ...cell, fontWeight: 700 })}>
          {value === null ? (
            'Too few'
          ) : (
            <span className={css({ display: 'inline-flex', alignItems: 'center', gap: '5px' })}>
              {isMissing && <Mark kind="warning" />}
              {view.format(value)}
            </span>
          )}
        </td>
      </>
    );
  };

  const draftProblem = change.error ?? draftMain.error;
  const canSave = Boolean(
    draft?.name.trim() && (draft.polygon || draft.states?.length) && !change.isPending
  );

  return (
    <MapFrame base={base} label={`${tool.name}: map with areas`}>
      <MapPointer
        map={map}
        layers={
          pen === 'states'
            ? ['states-fill']
            : pen === 'move'
              ? ['handles-dot', 'areas-fill', 'states-fill']
              : []
        }
        tip={(layer, properties) => {
          if (layer === 'areas-fill') return areas.find((a) => a.id === properties.id)?.name;
          if (layer === 'states-fill') return STATE_NAMES[String(properties.code)];
          return undefined;
        }}
        onPick={(layer, properties) => {
          if (pen === 'states') toggleState(String(properties.code));
          const area = layer === 'areas-fill' && saved.find((a) => a.id === properties.id);
          if (pen === 'move' && area && area.id !== current && !draft?.isNew) open(area);
        }}
      />

      {canEdit && (
        <MapPanel at={{ left: '16px', top: '16px' }}>
          <MapButtons
            label="Pen"
            options={PENS.map((p) => ({
              id: p.id,
              label: p.label,
              isDisabled: isFull && p.id !== 'move',
              icon: (
                <svg aria-hidden width="16" height="16" viewBox="0 0 16 16">
                  <path
                    d={p.path}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </svg>
              ),
            }))}
            value={pen}
            onPick={choosePen}
          />
          <p className={css({ margin: '8px 4px 0', fontSize: '13px', color: '#3D5C65' })}>
            {isFull
              ? `This map has ${MOST_AREAS} areas, the most it can hold.`
              : draft?.isChanged && pen !== 'states'
                ? handles
                  ? 'Drag a corner to change the area. Then save it on the right.'
                  : 'Give the area a name and save it on the right.'
                : HINTS[pen]}
          </p>
        </MapPanel>
      )}

      <MapPanel at={{ right: '56px', top: '16px' }} width="430px" label="Areas">
        <h3 className={css({ margin: 0, fontSize: '20px', lineHeight: '26px', fontWeight: 700 })}>
          Compare the areas
        </h3>
        <p className={css({ margin: '2px 0 10px', fontSize: '13px', color: '#3D5C65' })}>
          {areas.length
            ? `${view.step.label}, ${shownName(view.shown)}.`
            : canEdit
              ? 'Choose a pen above and make the first area.'
              : 'Nobody has made an area in this map yet.'}
        </p>
        <table className={css({ width: '100%', borderCollapse: 'collapse', fontSize: '14px' })}>
          <thead>
            <tr className={css({ fontSize: '12px', color: '#3D5C65' })}>
              {['Area', 'Records', ...(view.hasAverages ? ['Predicted', 'Happened'] : [])].map(
                (name, i) => (
                  <th
                    key={name}
                    scope="col"
                    className={css({
                      ...(i ? cell : first),
                      ...(i > 1 ? hiddenOnPhones : {}),
                      fontWeight: 600,
                    })}
                  >
                    {name}
                  </th>
                )
              )}
              <th scope="col" className={css({ ...cell, fontWeight: 600 })}>
                {measure.label}
              </th>
            </tr>
          </thead>
          <tbody>
            {areas.map((area, index) => {
              const numbers = numbersOf(area.id);
              const isCurrent = area.id === current;
              return (
                <tr
                  key={area.id}
                  className={css({ backgroundColor: isCurrent ? CHOSEN_FILL : 'transparent' })}
                >
                  <th scope="row" className={css(first)}>
                    <button
                      type="button"
                      aria-pressed={isCurrent}
                      onClick={() => !draft?.isNew && open(area)}
                      className={css({
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: 0,
                        borderWidth: 0,
                        backgroundColor: 'transparent',
                        fontFamily: 'inherit',
                        fontSize: '14px',
                        fontWeight: 600,
                        textAlign: 'left',
                        color: '#0B2A33',
                        cursor: 'pointer',
                      })}
                    >
                      {badge(index, letterOf(index))}
                      {area.name || 'Without a name'}
                    </button>
                  </th>
                  {cells(
                    numbers.main,
                    placeValue(view.shown, measure, numbers.main, numbers.older),
                    area.states?.length === 0
                      ? 'Click a state'
                      : !view.evaluation
                        ? 'No evaluation in this month'
                        : numbers.isPending
                          ? 'Counting…'
                          : area.polygon && !view.evaluation.has_positions
                            ? 'The file has no coordinates'
                            : 'Under 5 records'
                  )}
                </tr>
              );
            })}
            <tr>
              <th scope="row" className={css(first)}>
                <span className={css({ display: 'flex', alignItems: 'center', gap: '8px' })}>
                  {badge(-1, '·')} Whole country
                </span>
              </th>
              {cells(view.evaluation, view.country, 'No evaluation in this month')}
            </tr>
          </tbody>
        </table>

        {draft && (
          <form
            className={css({ marginTop: '16px' })}
            onSubmit={(event) => {
              event.preventDefault();
              if (canSave) save();
            }}
          >
            <label
              htmlFor="area-name"
              className={css({ fontSize: '13px', fontWeight: 600, color: '#3D5C65' })}
            >
              Name of the area
            </label>
            <Input
              id="area-name"
              value={draft.name}
              maxLength={60}
              onChange={(event) => {
                const name = event.currentTarget.value;
                setDraft((d) => d && { ...d, name });
              }}
            />
            <div className={css({ display: 'flex', gap: '10px', marginTop: '12px' })}>
              <Button type="submit" size="compact" isLoading={change.isPending} disabled={!canSave}>
                Save area
              </Button>
              <Button type="button" size="compact" kind="secondary" onClick={leaveDraft}>
                {draft.isNew ? 'Discard' : 'Close'}
              </Button>
              {!draft.isNew && (
                <Button
                  type="button"
                  size="compact"
                  kind="tertiary"
                  onClick={() =>
                    store(
                      saved.filter((a) => a.id !== draft.id),
                      leaveDraft
                    )
                  }
                >
                  Delete
                </Button>
              )}
            </div>
            {draftProblem ? <Problem error={draftProblem} /> : null}
          </form>
        )}
        {main.error ? <Problem error={main.error} /> : null}
      </MapPanel>
    </MapFrame>
  );
}

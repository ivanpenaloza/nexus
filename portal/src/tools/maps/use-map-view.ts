import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { formatCount } from '../../components/format';
import {
  allValues,
  AVERAGE_SCORE,
  differenceOf,
  evaluationOf,
  limitOf,
  mainVersion,
  measuresOf,
  missWord,
  readValue,
  stateRows,
  stepsOf,
  valueAt,
  versionsOf,
  worstFirst,
} from './places';
import { axisOf, changeScale, colorOf, formatChange, formatValue, levelScale } from './scale';
import { STATE_CODES } from './states';

import type { Model, PlaceNumbers, Places, Unit } from '../../api/types';
import type { Measure, Shown, StateRow, Version } from './places';

const PLAY_MS = 1200;
export const DIFFERENCE = 'difference';
export const versionId = (version: Version) => (version === null ? 'none' : String(version));

export type MapView = ReturnType<typeof useMapView>;

/**
 * What every kind of map shows: the month, the KPI, the version and the state, kept in the
 * address, with colours that stay the same in all of them.
 */
export function useMapView(model: Model, places: Places) {
  const [params, setParams] = useSearchParams();
  const [isPlaying, setIsPlaying] = useState(false);

  // --- What is chosen: the address says it, else a sensible start -----------------------
  const steps = useMemo(() => stepsOf(places.evaluations), [places]);
  const versions = useMemo(() => versionsOf(places.evaluations), [places]);
  const difference = useMemo(() => differenceOf(steps, model), [steps, model]);
  const measures = useMemo(() => measuresOf(places, model.model_type), [places, model]);

  const newest = places.evaluations[places.evaluations.length - 1];
  const measure =
    measures.find((m) => m.name === params.get('kpi')) ??
    measures.find((m) => newest.checks.some((c) => c.kpi === m.name)) ??
    measures[0];
  const versionParam = params.get('version');
  const shown: Shown = useMemo(() => {
    if (versionParam === DIFFERENCE && difference) return difference;
    const version = versions.find((v) => versionId(v) === versionParam);
    return { kind: 'version', version: version === undefined ? versions[0] : version };
  }, [versionParam, difference, versions]);

  const lastIndex = steps.length - 1;
  const lastWithVersion = steps.reduce(
    (found, step, i) => (evaluationOf(step, mainVersion(shown)) ? i : found),
    lastIndex
  );
  const fromAddress = steps.findIndex((s) => s.key === params.get('month'));
  const index = fromAddress >= 0 ? fromAddress : lastWithVersion;
  const step = steps[index];

  const rows = useMemo(() => stateRows(step, shown, measure), [step, shown, measure]);
  // The first choice rests on the newest month, so that it stays put while the months play.
  const worst =
    worstFirst(stateRows(steps[lastWithVersion], shown, measure), measure)[0]?.code ??
    rows.find((r) => r.status !== 'absent')?.code ??
    STATE_CODES[0];
  const stateParam = params.get('state') ?? '';
  const picked = STATE_CODES.includes(stateParam) ? stateParam : undefined;
  const chosen = picked ?? worst;

  const change = useCallback(
    (values: Record<string, string | undefined>) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          Object.entries(values).forEach(([key, value]) =>
            value === undefined ? next.delete(key) : next.set(key, value)
          );
          return next;
        },
        { replace: true }
      ),
    [setParams]
  );

  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = setTimeout(() => {
      const next = Math.min(index + 1, lastIndex);
      if (next === lastIndex) setIsPlaying(false);
      change({ month: steps[next].key });
    }, PLAY_MS);
    return () => clearTimeout(timer);
  }, [isPlaying, index, lastIndex, steps, change]);

  const play = () => {
    if (!isPlaying && index === lastIndex) change({ month: steps[0].key });
    setIsPlaying(!isPlaying);
  };
  const moveTo = (next: number) => {
    setIsPlaying(false);
    change({ month: steps[next].key });
  };

  // --- Colours and axes: from all months and versions, so that they never move ------------
  const isDifference = shown.kind === 'difference';
  const levels = useMemo(
    () => versions.map((version): Shown => ({ kind: 'version', version })),
    [versions]
  );
  const limit = limitOf(step, shown, measure);
  const country = valueAt(step, shown, measure);
  const { scale, axis, levelAxis } = useMemo(() => {
    const level = allValues(steps, levels, measure);
    const limits = steps.flatMap((s) =>
      levels.flatMap((l) => limitOf(s, l, measure)?.threshold ?? [])
    );
    const levelAxis = level.length ? axisOf([...level, ...limits], measure.unit, false) : undefined;
    if (!isDifference) {
      const scale = level.length ? levelScale(level, measure.unit) : undefined;
      return { scale, axis: levelAxis, levelAxis };
    }
    const changes = allValues(steps, [shown], measure);
    if (!changes.length) return { scale: undefined, axis: undefined, levelAxis };
    const reach = Math.max(...changes.map(Math.abs));
    return {
      scale: changeScale(changes, measure.unit, measure.better !== 'lower'),
      axis: axisOf([-reach, reach], measure.unit, true),
      levelAxis,
    };
  }, [steps, levels, measure, shown, isDifference]);
  /** For hexagons and records, where there are never enough cases for a KPI. */
  const average = measures.find((m) => m.name === AVERAGE_SCORE);
  const scoreScale = useMemo(() => {
    const values = average ? allValues(steps, levels, average) : [];
    return average && values.length ? levelScale(values, average.unit) : undefined;
  }, [average, steps, levels]);

  const colorFor = useCallback(
    (value: number | null) => (scale && value !== null ? colorOf(scale, value) : undefined),
    [scale]
  );

  const scoreUnit: Unit = model.model_type === 'binary' ? 'ratio' : 'number';
  const format = (value: number) =>
    isDifference ? formatChange(value, measure.unit) : formatValue(value, measure.unit);
  const evaluation = evaluationOf(step, mainVersion(shown));
  const older = isDifference ? evaluationOf(step, shown.older) : undefined;
  const valueFor = (r: Pick<StateRow, 'value' | 'status'>) => {
    if (r.value !== null) return format(r.value);
    if (r.status === 'few') return 'Too few';
    return evaluation ? 'Under 5' : 'No data';
  };
  const detailFor = (r: StateRow) =>
    [
      r.missesLimit && limit ? missWord(limit).toLowerCase() : undefined,
      r.events === null ? undefined : `${formatCount(r.events)} events`,
      r.rows === null ? 'no records to show' : `${formatCount(r.rows)} records`,
    ]
      .filter(Boolean)
      .join(', ');

  return {
    model,
    places,
    steps,
    index,
    step,
    versions,
    difference,
    measures,
    measure,
    shown,
    isDifference,
    isPlaying,
    play,
    moveTo,
    change,
    rows,
    /** The state in the address; `chosen` falls back to the one that needs a look. */
    picked,
    chosen,
    row: rows.find((r) => r.code === chosen)!,
    choose: (state: string) => change({ state }),
    evaluation,
    older,
    limit,
    country,
    scale,
    axis,
    levelAxis,
    scoreScale,
    scoreUnit,
    /** Whether the model has an average to compare with what happened. */
    hasAverages: average !== undefined,
    hasEvents: places.evaluations.some((e) => e.events !== null),
    format,
    formatScore: (value: number | null | undefined) => formatValue(value ?? null, scoreUnit),
    valueFor,
    detailFor,
    colorFor,
  };
}

/** The value of any place in what is shown; a difference needs the older version too. */
export function placeValue(
  shown: Shown,
  measure: Measure,
  main: PlaceNumbers | null | undefined,
  older: PlaceNumbers | null | undefined
): number | null {
  const value = readValue(main, measure);
  if (shown.kind === 'version') return value;
  const before = readValue(older, measure);
  return value === null || before === null ? null : value - before;
}

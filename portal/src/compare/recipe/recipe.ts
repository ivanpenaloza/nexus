import { formatKpi } from '../../components/format';
import { bySettingOrder, formatSetting, settingInfo } from './setting-names';

import type { KpiHead, TrainingRun } from '../../api/types';

/** A run with the KPIs it got on the records that are being looked at. */
export type Tried = {
  id: string;
  label: string;
  version: number | null;
  settings: TrainingRun['settings'];
  kpis: Record<string, number>;
};

/** A vertical line of the chart: a setting, or a KPI drawn with its best value on top. */
export type Axis = {
  key: string;
  label: string;
  kpi: KpiHead | undefined;
  isLog: boolean;
  isWhole: boolean;
  low: number;
  high: number;
};

/** The part of an axis that is kept, from 0 (bottom) to 1 (top). */
export type Box = [number, number];
export type Boxes = Record<string, Box>;

/** KPIs that say different things about a model; the others mostly repeat them. */
const FIRST_KPIS = ['auc', 'ks', 'recall', 'calibration_error'];
const KPI_AXES = 4;
const MOST_SETTINGS = 8;
const ROUNDING = 1e-9;

/** The files that the runs were measured on, the one with most runs first. */
export function filesOf(runs: TrainingRun[]): { name: string; runs: number }[] {
  const counts = new Map<string, number>();
  for (const run of runs) {
    for (const file of Object.keys(run.results)) counts.set(file, (counts.get(file) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, count]) => ({ name, runs: count }))
    .sort((a, b) => b.runs - a.runs || b.name.localeCompare(a.name));
}

export function triedOn(runs: TrainingRun[], file: string): Tried[] {
  return runs.flatMap(({ id, name, version, settings, results }) =>
    file in results
      ? { id, label: version ? `Version ${version}` : name, version, settings, kpis: results[file] }
      : []
  );
}

export function valueOf(axis: Axis, run: Tried): number | undefined {
  const value = axis.kpi ? run.kpis[axis.kpi.name] : run.settings[axis.key.slice(2)];
  return typeof value === 'number' ? value : undefined;
}

function toAxis(draft: Omit<Axis, 'low' | 'high' | 'isWhole'>, runs: Tried[]): Axis | undefined {
  const axis = { ...draft, low: 0, high: 0, isWhole: false };
  const values = runs.flatMap((run) => valueOf(axis, run) ?? []);
  if (!values.length) return undefined;
  const [low, high] = [Math.min(...values), Math.max(...values)];
  return {
    ...axis,
    low,
    high,
    isWhole: values.every(Number.isInteger),
    isLog: axis.isLog && low > 0,
  };
}

/** The settings that differ between the runs and are numbers. */
export function settingAxes(runs: Tried[]): Axis[] {
  const names = [...new Set(runs.flatMap((run) => Object.keys(run.settings)))];
  return names.sort(bySettingOrder).flatMap((name) => {
    if (runs.some((run) => typeof run.settings[name] === 'string')) return [];
    const { label, isLog = false } = settingInfo(name);
    const axis = toAxis({ key: `s:${name}`, label, isLog, kpi: undefined }, runs);
    return axis && axis.low < axis.high ? axis : [];
  });
}

/** With many settings, the ones that go most with the KPI, in their usual order. */
export function mainSettings(axes: Axis[], kpi: Axis, runs: Tried[]): Axis[] {
  if (axes.length <= MOST_SETTINGS) return axes;
  const kept = relations(axes, kpi, runs).slice(0, MOST_SETTINGS);
  return axes.filter((axis) => kept.some((relation) => relation.axis === axis));
}

export function kpiAxis(kpi: KpiHead, runs: Tried[]): Axis | undefined {
  return toAxis({ key: `k:${kpi.name}`, label: kpi.label, isLog: false, kpi }, runs);
}

/** A few KPIs, always with the chosen one. */
export function mainKpis(axes: Axis[], chosen: Axis): Axis[] {
  const known = axes.filter((axis) => FIRST_KPIS.includes(axis.kpi!.name));
  const main = [...known, ...axes.filter((axis) => !known.includes(axis))].slice(0, KPI_AXES);
  return main.includes(chosen) ? main : [...main, chosen];
}

const isFlipped = (axis: Axis) => axis.kpi !== undefined && !axis.kpi.higher_is_better;

/** Where a value sits on its axis, from 0 (bottom) to 1 (top). */
export function shareOf(axis: Axis, value: number): number {
  if (axis.low === axis.high) return 0.5;
  const scale = axis.isLog ? Math.log : (v: number) => v;
  const share = (scale(value) - scale(axis.low)) / (scale(axis.high) - scale(axis.low));
  return isFlipped(axis) ? 1 - share : share;
}

/** The value at a place of the axis: the opposite of shareOf. */
export function valueAt(axis: Axis, share: number): number {
  const from = isFlipped(axis) ? 1 - share : share;
  if (axis.isLog) return Math.exp(Math.log(axis.low) + from * Math.log(axis.high / axis.low));
  return axis.low + from * (axis.high - axis.low);
}

export function formatOn(axis: Axis, value: number): string {
  if (axis.kpi) return formatKpi(value, axis.kpi.unit);
  return formatSetting(axis.isWhole ? Math.round(value) : value);
}

export function passes(run: Tried, axes: Axis[], boxes: Boxes): boolean {
  return axes.every((axis) => {
    const box = boxes[axis.key];
    if (!box) return true;
    const value = valueOf(axis, run);
    if (value === undefined) return false;
    const share = shareOf(axis, value);
    return share >= box[0] - ROUNDING && share <= box[1] + ROUNDING;
  });
}

/** The runs that have the KPI, best first. */
export function bestFirst(runs: Tried[], kpi: Axis): Tried[] {
  const share = (run: Tried) => shareOf(kpi, valueOf(kpi, run)!);
  return runs.filter((run) => valueOf(kpi, run) !== undefined).sort((a, b) => share(b) - share(a));
}

/** How many runs "the best" are: ten, or a third when there are few. */
export function howManyBest(runs: number): number {
  return Math.max(1, Math.min(10, Math.floor(runs / 3)));
}

/** A box on the KPI that keeps only the best runs. */
export function bestBox(ordered: Tried[], kpi: Axis): Boxes {
  const count = howManyBest(ordered.length);
  if (ordered.length <= count) return {};
  const share = (index: number) => shareOf(kpi, valueOf(kpi, ordered[index])!);
  return { [kpi.key]: [(share(count - 1) + share(count)) / 2, 1] };
}

/** A box that keeps the runs with at most this value. */
export function atMostBox(axis: Axis, most: number): Boxes {
  return { [axis.key]: [0, Math.min(1, shareOf(axis, most))] };
}

export type Relation = {
  axis: Axis;
  /** From -1 to 1; positive when a higher setting goes with a better KPI. */
  strength: number;
  size: 'weak' | 'clear' | 'strong';
};

const FEWEST_FOR_RELATIONS = 8;

/** How much each setting goes with the KPI, the strongest first. */
export function relations(settings: Axis[], kpi: Axis, runs: Tried[]): Relation[] {
  return settings
    .flatMap((axis) => {
      const pairs = runs.flatMap((run) => {
        const [setting, result] = [valueOf(axis, run), valueOf(kpi, run)];
        return setting === undefined || result === undefined
          ? []
          : [[setting, shareOf(kpi, result)]];
      });
      if (pairs.length < FEWEST_FOR_RELATIONS) return [];
      const strength = correlation(ranks(pairs.map((p) => p[0])), ranks(pairs.map((p) => p[1])));
      // Below this, chance alone gives as much about one time in twenty.
      const chance = 2 / Math.sqrt(pairs.length);
      const size = Math.abs(strength);
      return {
        axis,
        strength,
        size:
          size < chance ? ('weak' as const) : size > 0.6 ? ('strong' as const) : ('clear' as const),
      };
    })
    .sort((a, b) => Math.abs(b.strength) - Math.abs(a.strength));
}

/** The place of each value in order; equal values share the average place. */
function ranks(values: number[]): number[] {
  const order = values.map((_, index) => index).sort((a, b) => values[a] - values[b]);
  const result: number[] = [];
  for (let start = 0; start < order.length;) {
    let end = start;
    while (end < order.length && values[order[end]] === values[order[start]]) end++;
    for (let i = start; i < end; i++) result[order[i]] = (start + end - 1) / 2;
    start = end;
  }
  return result;
}

function correlation(a: number[], b: number[]): number {
  const mean = (v: number[]) => v.reduce((sum, x) => sum + x, 0) / v.length;
  const [middleA, middleB] = [mean(a), mean(b)];
  let [together, spreadA, spreadB] = [0, 0, 0];
  a.forEach((x, i) => {
    together += (x - middleA) * (b[i] - middleB);
    spreadA += (x - middleA) ** 2;
    spreadB += (b[i] - middleB) ** 2;
  });
  return spreadA && spreadB ? together / Math.sqrt(spreadA * spreadB) : 0;
}

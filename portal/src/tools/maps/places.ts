import { dayParts, formatPeriod } from '../../components/format';
import { formatChange, formatGap, formatValue } from './scale';
import { STATE_CODES, STATE_NAMES } from './states';

import type {
  Check,
  Model,
  PlaceValues,
  Places,
  PlacesEvaluation,
  Region,
  Unit,
} from '../../api/types';

export const AVERAGE_SCORE = 'average_score';

/** What the map can show: a KPI, or the average score, which is neither good nor bad. */
export type Measure = {
  name: string;
  label: string;
  unit: Unit;
  description: string;
  better?: 'higher' | 'lower';
};
export type Version = number | null;
export type Shown =
  { kind: 'version'; version: Version } | { kind: 'difference'; newer: Version; older: Version };
/** One stop of the month slider: every version evaluated on the same days. */
export type Step = { key: string; label: string; tick: string; evaluations: PlacesEvaluation[] };
export type Limit = Pick<Check, 'operator' | 'threshold'>;
export type StateRow = {
  code: string;
  name: string;
  value: number | null;
  status: 'measured' | 'few' | 'absent';
  missesLimit: boolean;
  rows: number | null;
  events: number | null;
  averageScore: number | null;
};

export function measuresOf(places: Places, modelType: string): Measure[] {
  const measures: Measure[] = places.kpis.map((kpi) => ({
    name: kpi.name,
    label: kpi.label,
    unit: kpi.unit,
    description: kpi.description,
    better: kpi.higher_is_better ? 'higher' : 'lower',
  }));
  if (places.evaluations.some((e) => e.average_score !== null)) {
    measures.push({
      name: AVERAGE_SCORE,
      label: 'Average score',
      unit: modelType === 'binary' ? 'ratio' : 'number',
      description: 'The average of what the model predicts.',
    });
  }
  return measures;
}

// --- Months ---------------------------------------------------------------------------

const yearMonth = (iso: string | null | undefined) => iso?.slice(0, 7);
const isOneMonth = (e: PlacesEvaluation) => yearMonth(e.data_from) === yearMonth(e.data_to);

/** The key in the address: 2026-09 for a whole month, the two days for any other period. */
function periodKey(from: string, to: string): string {
  const [year, number] = from.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
  return from.endsWith('-01') && to === lastDay ? from.slice(0, 7) : `${from}_${to}`;
}

/** Groups the evaluations by the days their records cover; without days, by name. */
export function stepsOf(evaluations: PlacesEvaluation[]): Step[] {
  const steps = new Map<string, Step>();
  for (const evaluation of evaluations) {
    const { data_from: from, data_to: to, name } = evaluation;
    const key = from && to ? periodKey(from, to) : name;
    const step = steps.get(key);
    if (step) {
      step.evaluations.push(evaluation);
      continue;
    }
    steps.set(key, {
      key,
      label: from && to ? formatPeriod(from, to) : name,
      tick:
        from && to
          ? dayParts(from).month + (isOneMonth(evaluation) ? '' : ` to ${dayParts(to).month}`)
          : name,
      evaluations: [evaluation],
    });
  }
  // Months that repeat get their year; periods inside the same month get their first day.
  const all = [...steps.values()];
  const start = (step: Step) => step.evaluations[0].data_from;
  return all.map((step) => {
    const from = start(step);
    const twins = all.filter((s) => s !== step && s.tick === step.tick);
    if (!from || !twins.length) return step;
    const { day, month, year } = dayParts(from);
    const isSameMonth = twins.some((s) => yearMonth(start(s)) === yearMonth(from));
    return { ...step, tick: isSameMonth ? `${day} ${month}` : `${step.tick} ${year}` };
  });
}

/** What a stop of the slider is called: a month, another period or a named evaluation. */
export function stepWord(steps: Step[]): string {
  const evaluations = steps.map((s) => s.evaluations[0]);
  if (evaluations.some((e) => !e.data_from || !e.data_to)) return 'Evaluation';
  return evaluations.every(isOneMonth) ? 'Month' : 'Period';
}

// --- Versions -------------------------------------------------------------------------

export function versionsOf(evaluations: PlacesEvaluation[]): Version[] {
  return [...new Set(evaluations.map((e) => e.version))].sort((a, b) => (b ?? 0) - (a ?? 0));
}

export const versionName = (version: Version) =>
  version === null ? 'No version' : `Version ${version}`;

export const shownName = (shown: Shown) =>
  shown.kind === 'version'
    ? versionName(shown.version).toLowerCase()
    : `${versionName(shown.newer).toLowerCase()} minus ${versionName(shown.older).toLowerCase()}`;

/** The newest version against the one in production, or against the one before it. */
export function differenceOf(
  steps: Step[],
  model: Model
): Extract<Shown, { kind: 'difference' }> | undefined {
  const [newer, ...others] = versionsOf(steps.flatMap((s) => s.evaluations));
  const inProduction = model.versions.find((v) => v.stage === 'production')?.version;
  const older = others.find((v) => v === inProduction) ?? others[0];
  if (older === undefined) return undefined;
  const isComparable = steps.some((s) => evaluationOf(s, newer) && evaluationOf(s, older));
  return isComparable ? { kind: 'difference', newer, older } : undefined;
}

/** The latest evaluation of a version on the days of a step. */
export function evaluationOf(step: Step, version: Version): PlacesEvaluation | undefined {
  return step.evaluations
    .filter((e) => e.version === version)
    .reduce<PlacesEvaluation | undefined>((a, b) => (a && a.id > b.id ? a : b), undefined);
}

export const mainVersion = (shown: Shown): Version =>
  shown.kind === 'version' ? shown.version : shown.newer;

// --- Values ---------------------------------------------------------------------------

export function readValue(place: PlaceValues | null | undefined, measure: Measure): number | null {
  if (!place) return null;
  if (measure.name === AVERAGE_SCORE) return place.average_score;
  return place.kpis[measure.name] ?? null;
}

const regionOf = (evaluation: PlacesEvaluation | undefined, code: string): Region | undefined =>
  evaluation?.regions.find((r) => r.code === code);

/** The value of a state, or of the whole country when no state is given. */
export function valueAt(step: Step, shown: Shown, measure: Measure, code?: string): number | null {
  if (shown.kind === 'difference') {
    const newer = valueAt(step, { kind: 'version', version: shown.newer }, measure, code);
    const older = valueAt(step, { kind: 'version', version: shown.older }, measure, code);
    return newer === null || older === null ? null : newer - older;
  }
  const evaluation = evaluationOf(step, shown.version);
  return readValue(code ? regionOf(evaluation, code) : evaluation, measure);
}

/** Every value of a measure, of all states and months; the colours and axes rest on them. */
export function allValues(steps: Step[], shown: Shown[], measure: Measure): number[] {
  return steps
    .flatMap((step) =>
      shown.flatMap((s) => STATE_CODES.map((code) => valueAt(step, s, measure, code)))
    )
    .filter((v) => v !== null);
}

/** The threshold set for the KPI when the evaluation was run. A difference has none. */
export function limitOf(step: Step, shown: Shown, measure: Measure): Limit | undefined {
  if (shown.kind === 'difference') return undefined;
  return evaluationOf(step, shown.version)?.checks.find((c) => c.kpi === measure.name);
}

const isFloor = (limit: Limit) => limit.operator.startsWith('>');

export function misses(value: number, { operator, threshold }: Limit): boolean {
  if (operator === '>=') return value < threshold;
  if (operator === '>') return value <= threshold;
  if (operator === '<=') return value > threshold;
  return value >= threshold;
}

export const missWord = (limit: Limit) => (isFloor(limit) ? 'Under the limit' : 'Over the limit');

export function stateRows(step: Step, shown: Shown, measure: Measure): StateRow[] {
  const limit = limitOf(step, shown, measure);
  return STATE_CODES.map((code) => {
    const place = regionOf(evaluationOf(step, mainVersion(shown)), code);
    const value = valueAt(step, shown, measure, code);
    return {
      code,
      name: STATE_NAMES[code],
      value,
      status: value !== null ? 'measured' : place ? 'few' : 'absent',
      missesLimit: value !== null && limit !== undefined && misses(value, limit),
      rows: place?.rows ?? null,
      events: place?.events ?? null,
      averageScore: place?.average_score ?? null,
    };
  });
}

type Measured = StateRow & { value: number };
const isMeasured = (row: StateRow): row is Measured => row.value !== null;

/** States with a value, the worst first; an average score has no worst, so highest first. */
export function worstFirst(rows: StateRow[], measure: Measure): Measured[] {
  const sign = measure.better === 'higher' ? 1 : -1;
  return rows.filter(isMeasured).sort((a, b) => sign * (a.value - b.value));
}

// --- Words ----------------------------------------------------------------------------

/** The main thing the map says, in one or two sentences. */
export function finding(step: Step, shown: Shown, measure: Measure): string {
  const rows = stateRows(step, shown, measure);
  const ranked = worstFirst(rows, measure);
  const country = valueAt(step, shown, measure);
  const name = shownName(shown);
  if (!ranked.length) {
    const isMissing =
      !evaluationOf(step, mainVersion(shown)) ||
      (shown.kind === 'difference' && !evaluationOf(step, shown.older));
    return isMissing
      ? `There is no evaluation of ${name.replace(' minus ', ' and ')} here.`
      : `No state has enough cases to measure ${measure.label}.`;
  }
  const [worst] = ranked;

  if (shown.kind === 'difference') {
    if (!measure.better) {
      return `The average score changed most upwards in ${worst.name}: ${formatChange(worst.value, measure.unit)}.`;
    }
    const sign = measure.better === 'higher' ? 1 : -1;
    const better = ranked.filter((r) => sign * r.value > 0).length;
    const newer = versionName(shown.newer);
    const older = versionName(shown.older).toLowerCase();
    return `${newer} is better than ${older} in ${better} of ${ranked.length} states. The weakest change is in ${worst.name}: ${formatChange(worst.value, measure.unit)}.`;
  }

  const value = formatValue(worst.value, measure.unit);
  const against =
    country === null ? '' : `, against ${formatValue(country, measure.unit)} in the whole country`;
  if (!measure.better) return `The average score is highest in ${worst.name}: ${value}${against}.`;

  const limit = limitOf(step, shown, measure);
  const extreme = measure.better === 'higher' ? 'lowest' : 'highest';
  if (!limit) return `${worst.name} has the ${extreme} ${measure.label}: ${value}${against}.`;
  const missing = ranked.filter((r) => r.missesLimit);
  const side = missWord(limit).toLowerCase();
  const threshold = formatValue(limit.threshold, measure.unit);
  if (!missing.length) {
    return `No state is ${side} of ${threshold}. ${worst.name} is the ${extreme}: ${value}${against}.`;
  }
  if (missing.length === 1) {
    return `${missing[0].name} is ${side} of ${threshold}: ${formatValue(missing[0].value, measure.unit)}${against}.`;
  }
  return `${missing.length} states are ${side} of ${threshold}. ${worst.name} is the ${extreme}: ${value}${against}.`;
}

/** One sentence about the chosen state. */
export function stateSentence(
  row: StateRow,
  country: number | null,
  measure: Measure,
  shown: Shown
): string {
  if (row.status === 'absent') {
    return 'Fewer than 5 records here, so nothing is shown, to protect customers.';
  }
  if (row.value === null) return `Too few cases here to measure ${measure.label}.`;
  if (shown.kind === 'difference') {
    const change = `${measure.label} changed by ${formatChange(row.value, measure.unit)} from ${versionName(shown.older).toLowerCase()} to ${versionName(shown.newer).toLowerCase()}.`;
    return country === null
      ? change
      : `${change} In the whole country: ${formatChange(country, measure.unit)}.`;
  }
  const value = `${measure.label} is ${formatValue(row.value, measure.unit)}`;
  if (country === null) return `${value}.`;
  const gap = row.value - country;
  const text = formatGap(Math.abs(gap), measure.unit);
  if (/^0(\.0+)?( |$)/.test(text)) return `${value}, the same as the whole country.`;
  return `${value}, ${text} ${gap < 0 ? 'below' : 'above'} the whole country.`;
}

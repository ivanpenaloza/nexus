import type { PipelineDetail, PipelineVersion, RunBrief, RunCell, Trigger } from '../types';

const STEPS = [
  1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 10800, 21600, 43200,
  86400,
];
/** A time this many times the middle one would flatten all the others. */
const TOO_LONG = 4;

/** The smallest pleasant step that divides a time in at most `parts`. */
export const stepFor = (seconds: number, parts: number) =>
  STEPS.find((step) => seconds / step <= parts) ?? Math.ceil(seconds / parts / 86400) * 86400;

export function middle(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

export type TimeScale = { top: number; ticks: number[]; isCut: (seconds: number) => boolean };

/**
 * An axis from 0 for times that can be seconds or hours. A few times that are far longer than
 * the `usual` ones are cut, so that the others can still be read. The axis reaches `atLeast`.
 */
export function timeScale(values: number[], usual: number | null, atLeast = 0): TimeScale {
  const typical = usual ?? middle(values) ?? 0;
  const most = Math.max(typical * TOO_LONG, atLeast * 2);
  const fair = typical ? values.filter((value) => value <= most) : values;
  const longest = Math.max(1, ...fair, typical, atLeast);
  const step = stepFor(longest * 1.1, 5);
  const top = Math.ceil((longest * 1.1) / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  return { top, ticks, isCut: (seconds) => seconds > top };
}

const NO_LIMIT: Trigger[] = ['manual', 'past', 'data'];

/** Seconds from the start of the schedule to the time limit; null when it has none. */
export function limitSeconds({
  schedule,
  finish_by,
}: Pick<PipelineVersion, 'schedule' | 'finish_by'>): number | null {
  const [minute, hour] = schedule?.split(' ') ?? [];
  if (!finish_by || !/^\d+$/.test(minute ?? '') || !/^\d+$/.test(hour ?? '')) return null;
  const [endHour, endMinute] = finish_by.split(':').map(Number);
  const minutes = endHour * 60 + endMinute - Number(hour) * 60 - Number(minute);
  return (minutes > 0 ? minutes : minutes + 24 * 60) * 60;
}

/** The moment a run had to end, by the version it used. Only runs of the schedule have one. */
export function limitOf(
  run: RunBrief & { version: number },
  versions: PipelineDetail['versions']
): number | null {
  const version = versions.find((one) => one.number === run.version);
  const limit = version && !NO_LIMIT.includes(run.trigger) && limitSeconds(version);
  return limit ? new Date(run.expected_at).getTime() + limit * 1000 : null;
}

/** Parts of a run, in seconds from its start, in which no try that finished was going. */
export function waitsOf(run: RunBrief & { cells: RunCell[] }): [number, number][] {
  if (!run.started_at || !run.finished_at) return [];
  const start = new Date(run.started_at).getTime();
  const from = (moment: string) => (new Date(moment).getTime() - start) / 1000;
  const total = from(run.finished_at);
  const busy = run.cells
    .flatMap((cell) =>
      cell.started_at && cell.finished_at
        ? [[from(cell.started_at), from(cell.finished_at)] as const]
        : []
    )
    .sort((a, b) => a[0] - b[0]);
  const waits: [number, number][] = [];
  let until = 0;
  for (const [begins, ends] of busy) {
    if (begins - until > total / 8) waits.push([until, begins]);
    until = Math.max(until, ends);
  }
  return waits;
}

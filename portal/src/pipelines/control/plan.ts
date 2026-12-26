import { isUnfinished } from '../hooks';

import type { RunBrief } from '../types';

/** One row of the time line. Times are in milliseconds. */
export type Lane = {
  name: string;
  /** `held`: nobody knows when it starts. */
  kind: 'going' | 'next' | 'mine' | 'held';
  start: number;
  end: number;
  /** Runs one after the other. */
  parts: number;
};

const SOON = 5000;

/** The runs that go one at a time. Past days run on a copy of the pipeline, so they do not wait. */
export const goingRuns = (runs: RunBrief[]) =>
  runs.filter((run) => run.trigger !== 'past' && isUnfinished(run.state));

/** What runs now and what waits behind it, one run at a time. */
export function lanesOf(
  runs: RunBrief[],
  usualSeconds: number | null,
  now: number,
  isHeld: boolean
): Lane[] {
  const usual = (usualSeconds ?? 0) * 1000;
  let free = now;
  const going = goingRuns(runs);
  const running = going.filter((run) => run.state === 'running');
  const waiting = going.filter((run) => run.state !== 'running');
  return [
    ...running.map((run): Lane => {
      const start = run.started_at ? new Date(run.started_at).getTime() : now;
      const end = Math.max(start + usual, now + SOON);
      free = Math.max(free, end);
      return { name: `Run ${run.number}`, kind: 'going', start, end, parts: 1 };
    }),
    ...waiting.map((run): Lane => {
      const name = `Run ${run.number}`;
      if (isHeld) return { name, kind: 'held', start: now, end: now, parts: 1 };
      const start = free;
      free += usual;
      return { name, kind: 'next', start, end: free, parts: 1 };
    }),
  ];
}

/** When the last of these ends, or now. */
export const endOf = (lanes: Lane[], now: number) =>
  Math.max(now, ...lanes.filter((lane) => lane.kind !== 'held').map((lane) => lane.end));

const STEPS = [
  5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14_400, 21_600, 43_200, 86_400,
].map((seconds) => seconds * 1000);

/** The ends of a time line and the places of its ticks, so that about five of them fit. */
export function scaleOf(lanes: Lane[], now: number) {
  const first = Math.min(now, ...lanes.map((lane) => lane.start));
  const last = Math.max(now + 30_000, ...lanes.map((lane) => lane.end));
  const step = STEPS.find((one) => (last - first) / one <= 4) ?? Math.ceil((last - first) / 4);
  const from = Math.floor(first / step) * step;
  const to = Math.ceil(last / step) * step;
  const ticks = [];
  for (let at = from; at <= to; at += step) ticks.push(at);
  return { from, to, step, ticks };
}

import { isUnfinished } from '../hooks';
import { markOfRun, RUN_WORDS } from '../marks';
import { chosenPath } from '../paths';
import { addDays, clock, clockWithSeconds, dayAndClock, dayOf, lasted, shortDay } from '../time';

import type { MarkName } from '../marks';
import type { Pipeline, RunBrief, ScheduleItem } from '../types';

/** One run on the day that is shown. Times are minutes since the start of that day. */
export type Placed = {
  item: ScheduleItem;
  /** What else is known about it, when it is one of the newest runs. */
  run: RunBrief | undefined;
  expected: number;
  from: number | null;
  to: number | null;
  limit: number | null;
  /** It belongs to an earlier day and was still going, or only started, on this one. */
  isFromBefore: boolean;
};
export type DayRow = { pipeline: Pipeline; runs: Placed[] };
export type Hours = { from: number; to: number };

const DAY = 1440;
const daysBetween = (first: string, second: string) =>
  Math.round((Date.parse(second) - Date.parse(first)) / 86_400_000);

export const idOf = (pipeline: Pipeline) => `${pipeline.project}/${pipeline.key}`;
export const idOfItem = (item: ScheduleItem) => `${item.project}/${item.pipeline}`;
export const runOf = (item: ScheduleItem, pipeline: Pipeline) =>
  item.number === null ? undefined : pipeline.recent.find((run) => run.number === item.number);

export function minuteOn(day: string, moment: string): number {
  const [h, m, s] = clockWithSeconds(moment).split(':').map(Number);
  return daysBetween(day, dayOf(moment)) * DAY + h * 60 + m + s / 60;
}

const minuteOrNull = (day: string, moment: string | null) =>
  moment === null ? null : minuteOn(day, moment);

function place(item: ScheduleItem, pipeline: Pipeline, day: string, now: string): Placed {
  const end = item.finished_at ?? (item.state === 'running' ? now : item.started_at);
  const expected = minuteOn(day, item.at);
  return {
    item,
    run: runOf(item, pipeline),
    expected,
    from: minuteOrNull(day, item.started_at),
    to: minuteOrNull(day, end),
    limit: minuteOrNull(day, item.finish_by_at),
    isFromBefore: expected < 0,
  };
}

/** A row for every pipeline: first those that run on the day, by hour, then the others. */
export function rowsOf(
  pipelines: Pipeline[],
  items: ScheduleItem[],
  day: string,
  now: string
): DayRow[] {
  const rows = pipelines.map((pipeline) => ({
    pipeline,
    runs: items
      .filter((item) => idOfItem(item) === idOf(pipeline))
      .map((item) => place(item, pipeline, day, now))
      .filter(
        ({ expected, from, to }) =>
          (expected >= 0 && expected < DAY) ||
          (expected < 0 && from !== null && from < DAY && to !== null && to >= 0)
      )
      .sort((a, b) => a.expected - b.expected),
  }));
  const first = ({ runs }: DayRow) => runs.find((run) => !run.isFromBefore)?.expected ?? DAY;
  return rows.sort(
    (a, b) => Number(b.runs.length > 0) - Number(a.runs.length > 0) || first(a) - first(b)
  );
}

/** The hours with something in them, at least two. */
export function busyHours(rows: DayRow[], nowMinute: number | null): Hours {
  const points = rows.flatMap(({ pipeline, runs }) =>
    runs.flatMap((run) => [
      run.expected,
      (run.from ?? run.expected) + (pipeline.usual_seconds ?? 0) / 60,
      ...[run.from, run.to, run.limit].filter((minute) => minute !== null),
    ])
  );
  if (nowMinute !== null) points.push(nowMinute);
  const inside = points.filter((minute) => minute >= 0 && minute <= DAY);
  if (!inside.length) return { from: 0, to: DAY };
  const from = Math.max(0, Math.floor((Math.min(...inside) - 10) / 15) * 15);
  // Room on the right for the words beside the last limit.
  const last = Math.max(...inside);
  const to = Math.min(DAY, Math.ceil((last + Math.max(20, (last - from) * 0.15)) / 30) * 30);
  return to - from >= 120 ? { from, to } : { from: Math.min(from, DAY - 120), to: from + 120 };
}

export function ticksOf({ from, to }: Hours): number[] {
  const step = [15, 30, 60, 120, 240].find((minutes) => (to - from) / minutes <= 7) ?? 240;
  const first = Math.ceil(from / step) * step;
  return Array.from({ length: Math.floor((to - first) / step) + 1 }, (_, i) => first + i * step);
}

/** "09:00", from minutes since the start of the day. */
export const clockOf = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(Math.floor(minute % 60)).padStart(2, '0')}`;

const after = (moment: string, seconds: number) => new Date(Date.parse(moment) + seconds * 1000);

export type Result = { mark: MarkName; head: string; detail: string; to: string | undefined };

/** How a run went, or what is expected of it, in two short lines. */
export function resultOf(placed: Placed, pipeline: Pipeline, now: string): Result {
  const { item, run } = placed;
  const { state, started_at: started, finished_at: finished } = item;
  const usual = pipeline.usual_seconds;
  const to =
    item.number === null ? undefined : chosenPath(pipeline.project, pipeline.key, item.number);
  if (state === 'planned')
    return {
      mark: 'waiting',
      head: 'Planned',
      detail: usual ? `ends about ${clock(after(item.at, usual))}` : '',
      to,
    };

  const took = started && finished ? (Date.parse(finished) - Date.parse(started)) / 1000 : null;
  const details: string[] = [];
  let head = RUN_WORDS[state] + (finished ? ` ${clock(finished)}` : '');

  if (state === 'running' && started) {
    const end = usual ? after(started, usual) : null;
    if (end && end > new Date(now)) details.push(`ends about ${clock(end)}`);
    else {
      const soFar = (Date.parse(now) - Date.parse(started)) / 1000;
      details.push(`${lasted(soFar)} so far`);
    }
  } else if (state === 'succeeded' && item.is_late && finished) {
    head = `Late, ended ${clock(finished)}`;
    const over = item.finish_by_at
      ? (Date.parse(finished) - Date.parse(item.finish_by_at)) / 1000
      : 0;
    if (started && placed.isFromBefore) details.push(`started ${clock(started)}`);
    else if (started && dayOf(started) !== dayOf(item.at))
      details.push(`on ${shortDay(dayOf(finished))}, started ${clock(started)}`);
    else if (over > 0) details.push(`${lasted(over)} after the limit`);
  } else if (state === 'succeeded') {
    if (took !== null) details.push(lasted(took));
    if (item.finish_by_at) details.push('on time');
  } else if (state === 'failed' || state === 'stopped') {
    if (run?.failed_block) details.push(`in ${run.failed_block.title}`);
    if (took !== null) details.push(`after ${lasted(took)}`);
  } else if (state === 'missed') details.push(item.problem ?? 'it did not run');

  if (run?.trigger === 'past') details.push(`for ${shortDay(run.as_of)}`);
  else if (placed.isFromBefore) details.push(`the run of ${shortDay(dayOf(item.at))}`);
  if (item.is_late && isUnfinished(state)) details.push('late');
  return { mark: markOfRun({ ...item, state }), head, detail: details.join(', '), to };
}

/** Why a pipeline has nothing on a day. */
export function whyIdle(pipeline: Pipeline, day: string, now: string): string {
  const { paused_at: since, paused_by: by, next_runs: next } = pipeline;
  if (pipeline.wanted === 'pausing') return 'It pauses when the run that is going ends';
  if (pipeline.wanted === 'paused' && since && day >= dayOf(since))
    return `Paused${by ? ` by ${by}` : ''} since ${shortDay(dayOf(since))}`;
  if (pipeline.starts_with) return 'It has no time: it follows its data';
  if (!pipeline.schedule) return 'No run on this day. It runs only by hand';
  if (day >= dayOf(now) && next.length)
    return `No run on this day. Next: ${dayAndClock(next[0], now)}`;
  return 'No run on this day';
}

/** The first and last day of a month such as "2026-12". */
export function rangeOf(month: string): [string, string] {
  const first = `${month}-01`;
  return [first, addDays(moveMonth(month, 1) + '-01', -1)];
}
export function moveMonth(month: string, by: number): string {
  const moved = new Date(`${month}-15T12:00:00Z`);
  moved.setUTCMonth(moved.getUTCMonth() + by);
  return moved.toISOString().slice(0, 7);
}

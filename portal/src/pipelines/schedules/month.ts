import { MARKS, markOfRun } from '../marks';
import { clock, dayOf, longDay, secondsOf } from '../time';
import { idOf, idOfItem, rangeOf } from './day';
import { isFilled } from './missed';

import type { MarkName } from '../marks';
import type { Pipeline, ScheduleItem } from '../types';

export type DayKind = MarkName | 'planned';
export type CalendarDay = {
  day: string;
  kind: DayKind | null;
  /** The number of runs, or what the only run says. */
  text: string;
  /** Left out where there is little room. */
  word: string;
  says: string;
};

/** The first of these that a day has gives it its mark. */
const ORDER: DayKind[] = [
  'failed',
  'missed',
  'late',
  'running',
  'waiting',
  'stopped',
  'finished',
  'planned',
];
export const BAD: (DayKind | null)[] = ['failed', 'missed', 'late'];
export const wordOf = (kind: DayKind) => (kind === 'planned' ? 'Planned' : MARKS[kind].word);

const some = (count: number) => `${count} ${count === 1 ? 'run' : 'runs'}`;

function shortly(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

/** Every day of the month with its runs; `isOne` when only one pipeline is shown. */
export function daysOf(
  month: string,
  items: ScheduleItem[],
  pipelines: Pipeline[],
  isOne: boolean
): CalendarDay[] {
  const known = new Map(pipelines.map((pipeline) => [idOf(pipeline), pipeline]));
  const byDay = new Map<string, { item: ScheduleItem; kind: DayKind }[]>();
  for (const item of items) {
    const pipeline = known.get(idOfItem(item));
    if (!pipeline) continue;
    const kind =
      item.state === 'planned'
        ? 'planned'
        : isFilled(item, pipeline, items)
          ? 'finished'
          : markOfRun({ ...item, state: item.state });
    const day = dayOf(item.at);
    byDay.set(day, [...(byDay.get(day) ?? []), { item, kind }]);
  }
  const last = Number(rangeOf(month)[1].slice(8));
  return Array.from({ length: last }, (_, i) => {
    const day = `${month}-${String(i + 1).padStart(2, '0')}`;
    const runs = byDay.get(day) ?? [];
    const counts = ORDER.map((kind) => ({
      kind,
      count: runs.filter((run) => run.kind === kind).length,
    })).filter(({ count }) => count > 0);
    const kind = counts[0]?.kind ?? null;
    const tally = counts.map((one) => `${one.count} ${wordOf(one.kind).toLowerCase()}`).join(', ');
    const says = `${longDay(day)}: ${runs.length ? `${some(runs.length)}, ${tally}` : 'no runs'}`;
    if (!kind) return { day, kind, text: '', word: '', says };
    if (BAD.includes(kind) && !(isOne && kind === 'late'))
      return { day, kind, text: String(counts[0].count), word: wordOf(kind).toLowerCase(), says };
    const seconds = secondsOf(runs[0].item);
    if (isOne && runs.length === 1 && (kind === 'planned' || seconds !== null))
      return {
        day,
        kind,
        text: kind === 'planned' ? clock(runs[0].item.at) : shortly(seconds!),
        word: '',
        says,
      };
    const [text, word] = some(runs.length).split(' ');
    return { day, kind, text, word, says };
  });
}

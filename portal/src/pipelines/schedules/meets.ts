import { dayOf } from '../time';
import { idOf, idOfItem } from './day';

import type { Pipeline, ScheduleItem } from '../types';

/** The time a run is expected to take, in milliseconds. */
export type Span = { id: string; name: string; from: number; to: number };
export type Meeting = { first: Span; second: Span; from: number; to: number };

/** Until a pipeline has run, a minute is a fair guess. */
const lengthOf = (seconds: number | null) => (seconds ?? 60) * 1000;

export const spanOf = (id: string, name: string, at: string, usual: number | null): Span => ({
  id,
  name,
  from: Date.parse(at),
  to: Date.parse(at) + lengthOf(usual),
});

export function plannedSpans(items: ScheduleItem[], pipelines: Pipeline[]): Span[] {
  const known = new Map(pipelines.map((pipeline) => [idOf(pipeline), pipeline]));
  return items.flatMap((item) => {
    const pipeline = known.get(idOfItem(item));
    if (item.state !== 'planned' || !pipeline) return [];
    return [spanOf(idOf(pipeline), pipeline.name, item.at, pipeline.usual_seconds)];
  });
}

/** Times when runs of two pipelines go on together. */
export function meetingsOf(spans: Span[]): Meeting[] {
  const sorted = [...spans].sort((a, b) => a.from - b.from);
  return sorted.flatMap((first, i) => {
    const found: Meeting[] = [];
    for (let j = i + 1; j < sorted.length && sorted[j].from < first.to; j++) {
      const second = sorted[j];
      if (second.id !== first.id)
        found.push({ first, second, from: second.from, to: Math.min(first.to, second.to) });
    }
    return found;
  });
}

/** "A and B run at the same time on 7 of the next 31 days", or nothing. */
export function sayMeetings(meetings: Meeting[], days: number): string | null {
  const pairs = new Map<string, { names: string; days: Set<string> }>();
  for (const { first, second, from } of meetings) {
    const [a, b] = [first, second].sort((x, y) => x.id.localeCompare(y.id));
    const key = `${a.id} ${b.id}`;
    const pair = pairs.get(key) ?? { names: `${a.name} and ${b.name}`, days: new Set() };
    pair.days.add(dayOf(from));
    pairs.set(key, pair);
  }
  const [first, ...others] = [...pairs.values()].sort((a, b) => b.days.size - a.days.size);
  if (!first) return null;
  const more = others.length ? `. ${others.length} more like this` : '';
  return `${first.names} run at the same time on ${first.days.size} of the next ${days} days${more}`;
}

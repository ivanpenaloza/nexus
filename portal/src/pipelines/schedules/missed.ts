import { isUnfinished } from '../hooks';
import { dayOf } from '../time';
import { idOf, idOfItem } from './day';

import type { Pipeline, ScheduleItem } from '../types';

export type MissedOf = {
  pipeline: Pipeline;
  days: string[];
  /** The run after them, when it also started late. */
  late: ScheduleItem | undefined;
};

/** A missed run whose day another run has done since, or is doing. */
export const isFilled = (
  item: ScheduleItem,
  pipeline: Pipeline,
  items: ScheduleItem[]
): boolean => {
  if (item.state !== 'missed') return false;
  const others = items.filter((other) => idOfItem(other) === idOf(pipeline));
  return [...others, ...pipeline.recent].some(
    (run) =>
      run.as_of === item.as_of &&
      run.number !== item.number &&
      run.state !== 'planned' &&
      (run.state === 'succeeded' || isUnfinished(run.state))
  );
};

/** Days without a run that nobody has run since, for each pipeline. */
export function missedOf(pipelines: Pipeline[], items: ScheduleItem[]): MissedOf[] {
  return pipelines.flatMap((pipeline) => {
    const own = items.filter((item) => idOfItem(item) === idOf(pipeline));
    const missed = own.filter((item) => item.state === 'missed' && !isFilled(item, pipeline, own));
    if (!missed.length) return [];
    const days = [...new Set(missed.map((item) => item.as_of))].sort();
    const late = own.find(
      (item) =>
        item.started_at !== null &&
        dayOf(item.at) >= days[days.length - 1] &&
        dayOf(item.started_at) > dayOf(item.at)
    );
    return [{ pipeline, days, late }];
  });
}

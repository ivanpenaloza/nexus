import { formatKpi } from '../../components/format';
import { clockWithSeconds, dayOf, shortDay } from '../time';

import type { Field, Metric, MetricUnit, RunBrief } from '../types';

/** "78.1%", "4,120" or the text itself. */
export function valueText(value: number | string | null, unit: MetricUnit): string {
  if (typeof value === 'string') return value;
  return value === null ? 'No value' : formatKpi(value, unit).replace('.0%', '%');
}

/** "at least 75%", or nothing when it has no limit. */
export function limitText(metric: Pick<Metric, 'at_least' | 'at_most' | 'unit'>): string {
  const limits = [];
  if (metric.at_least !== null) limits.push(`at least ${valueText(metric.at_least, metric.unit)}`);
  if (metric.at_most !== null) limits.push(`at most ${valueText(metric.at_most, metric.unit)}`);
  return limits.join(', ');
}

/** Whether a number is inside its limits; undefined when it has none, or no number. */
export function isMet({ value, at_least, at_most }: Metric): boolean | undefined {
  if (typeof value !== 'number' || (at_least === null && at_most === null)) return undefined;
  return (at_least === null || value >= at_least) && (at_most === null || value <= at_most);
}

/** The value of a setting as people read it. */
export function settingText(value: unknown, field: Pick<Field, 'unit' | 'options'>): string {
  if (value === null || value === undefined || value === '') return 'None';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    const unit = field.unit === '%' ? '%' : field.unit && ` ${field.unit}`;
    return value.toLocaleString('en-US', { maximumFractionDigits: 6 }) + unit;
  }
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every((one) => typeof one !== 'object')) {
    return value.length ? value.join(', ') : 'None';
  }
  return JSON.stringify(value);
}

/** "09:00:05", with the day before it when it is not the day the run is about. */
export function momentOf(moment: string, day: string, zone: string): string {
  const of = dayOf(moment, zone);
  return `${of === day ? '' : `${shortDay(of)}, `}${clockWithSeconds(moment, zone)}`;
}

/** Who or what a run comes from, as the start of a sentence. */
export function startedBy(run: Pick<RunBrief, 'trigger' | 'requested_by'>): string {
  if (run.trigger === 'schedule') return 'Started by the schedule';
  if (run.trigger === 'sample') return 'It came with the sample project. Started';
  const who = run.requested_by ? ` by ${run.requested_by}` : '';
  return run.trigger === 'past'
    ? `Started${who}, with other past days,`
    : `Started${who || ' by hand'}`;
}

export const plural = (count: number, word: string) =>
  `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;

/** "a", "a and b", "a, b and c" */
export const listed = (words: string[]) =>
  words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

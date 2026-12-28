import { formatKpi } from '../../components/format';
import { dataWords } from '../about-data';
import { BLOCK_WORDS, markOfRun, RUN_WORDS } from '../marks';
import {
  clock,
  clockWithSeconds,
  dayAndClock,
  dayOf,
  lasted,
  longDay,
  secondsOf,
  shortDay,
} from '../time';

import type { MarkName } from '../marks';
import type {
  Field,
  Metric,
  Pipeline,
  RunBlock,
  RunBrief,
  RunCell,
  RunRow,
  Trigger,
} from '../types';

/** "Mexico City time" */
export const zoneWords = (zone: string) =>
  `${(zone.split('/').pop() ?? zone).replaceAll('_', ' ')} time`;

/** "tomorrow at 09:00", inside a sentence. */
export function whenWords(moment: string, zone: string): string {
  const [day, time] = dayAndClock(moment, Date.now(), zone).split(', ');
  const isNear = /^(Today|Tomorrow|Yesterday)$/.test(day);
  return `${isNear ? day.toLowerCase() : `on ${day}`} at ${time}`;
}

/** "Thu 24 Dec" */
export const dayTitle = (day: string) => `${longDay(day).slice(0, 3)} ${shortDay(day)}`;
export const runName = (run: RunBrief) => `Run ${run.number}, ${shortDay(run.as_of)}`;

/** "1 block", "6 blocks" */
export const counted = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** "Extract", "Extract and Features", "Extract, Features and Evaluate" */
export const listed = (words: string[]) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

export const isAgain = (cell: Pick<RunCell, 'state' | 'attempts'>) =>
  cell.state === 'succeeded' && cell.attempts > 1;

export const markOfRow = (
  run: Pick<RunRow, 'state' | 'is_late'> & { cells: Pick<RunCell, 'state' | 'attempts'>[] }
): MarkName => {
  const mark = markOfRun(run);
  return mark === 'finished' && run.cells.some(isAgain) ? 'again' : mark;
};

export function runWord(
  run: Pick<RunBrief, 'state' | 'is_late'> & { cells?: Pick<RunCell, 'state' | 'attempts'>[] }
): string {
  if (run.state !== 'succeeded') return RUN_WORDS[run.state];
  if (run.is_late) return 'Finished late';
  const tries = Math.max(1, ...(run.cells ?? []).filter(isAgain).map((cell) => cell.attempts));
  return tries > 1 ? `Finished, ${tries} tries` : 'Finished';
}

export const blockWord = (cell: Pick<RunCell, 'state' | 'attempts'>) =>
  isAgain(cell) ? `Finished, try ${cell.attempts}` : BLOCK_WORDS[cell.state];

export function startedBy(run: { trigger: Trigger; requested_by: string | null }): string {
  if (run.trigger === 'schedule') return 'Schedule';
  if (run.trigger === 'sample') return 'Sample';
  if (run.trigger === 'past') return 'Past days';
  if (run.trigger === 'data') return 'New data';
  return run.requested_by ?? 'By hand';
}

const lower = (text: string) => text[0].toLowerCase() + text.slice(1);

/** One run in a line, for the readout and for screen readers. */
export function runLine(run: RunRow, now: number, zone: string): string {
  const seconds = run.seconds ?? secondsOf(run, now);
  const took = seconds === null ? '' : `, ${lasted(seconds)}`;
  const name = runName(run);
  if (run.state === 'running')
    return `${name}: running${seconds === null ? '' : ` for ${lasted(seconds)}`}`;
  if (run.state === 'failed') {
    const where = run.failed_block ? ` in ${run.failed_block.title}` : '';
    return `${name}: failed${where}${took && ` after ${took.slice(2)}`}`;
  }
  if (run.state === 'missed') return `${name}: missed at ${clock(run.expected_at, zone)}`;
  if (!run.finished_at) return `${name}: ${lower(RUN_WORDS[run.state])}`;
  const word = lower(run.is_late ? 'Finished late' : RUN_WORDS[run.state]);
  return `${name}: ${word} at ${clockWithSeconds(run.finished_at, zone)}${took}`;
}

/** One block of one run in a line. */
export function cellLine(title: string, run: RunRow, cell: RunCell | undefined, now: number) {
  const name = `${title}, ${shortDay(run.as_of)}, run ${run.number}`;
  if (!cell) return `${name}: not a block of version ${run.version}`;
  const seconds = cell.seconds ?? secondsOf(cell, now);
  const isGoing = cell.state === 'running';
  const took =
    seconds === null || cell.state === 'waiting' || cell.state === 'queued'
      ? ''
      : `${isGoing ? ' for' : cell.state === 'failed' ? ' after' : ' in'} ${lasted(seconds)}`;
  const tries = isAgain(cell) ? `finished on try ${cell.attempts}` : lower(BLOCK_WORDS[cell.state]);
  return `${name}: ${tries}${cell.state === 'retrying' ? '' : took}`;
}

/** What a chosen run did, in a few sentences. */
export function runStory(about: {
  run: RunBrief;
  blocks: RunBlock[];
  now: number;
  zone: string;
  limit: number | null;
  usualSeconds: number | null;
}): string {
  const { run, blocks, now, zone, limit } = about;
  const seconds = run.seconds ?? secondsOf(run, now);
  const after = seconds === null ? '' : ` after ${lasted(seconds)}`;
  switch (run.state) {
    case 'requested':
      return 'Someone asked for this run. Airflow does not have it yet.';
    case 'queued':
      return 'It waits for its turn. Its first block starts when there is a free place.';
    case 'running': {
      const going = blocks
        .filter((block) => block.state === 'running')
        .map((block) => {
          const usual = block.usual_seconds;
          return `${block.title} has been running for ${lasted(secondsOf(block, now) ?? 0)}${
            usual ? ` and usually takes ${lasted(usual)}` : ''
          }.`;
        });
      const retrying = blocks
        .filter((block) => block.state === 'retrying')
        .map(
          (block) =>
            `${block.title} failed and is tried again${
              block.retry_at ? ` at ${clockWithSeconds(block.retry_at, zone)}` : ' soon'
            }.`
        );
      const end = expectedEnd(run, about.usualSeconds);
      return [
        `${run.blocks_done} of ${counted(run.blocks_total, 'block')} finished.`,
        ...going,
        ...retrying,
        end && end > now ? `The run should end about ${clock(end, zone)}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    }
    case 'failed': {
      const where = run.failed_block?.title ?? 'The run';
      const isAnyLeft = blocks.some((block) => block.state === 'not_run');
      return `${where} failed${after}. ${run.problem ?? ''}${
        isAnyLeft ? ' The blocks after it did not run.' : ''
      }`.trim();
    }
    case 'missed':
      return (
        run.problem ??
        `It did not start at ${clock(run.expected_at, zone)}, because the computer was off or the pipeline was paused.`
      );
    case 'stopped':
      return run.problem ?? `Someone stopped it${after}.`;
    case 'succeeded': {
      const end = run.finished_at ? new Date(run.finished_at).getTime() : null;
      const spare = limit !== null && end !== null ? (limit - end) / 1000 : null;
      const against =
        spare === null
          ? ''
          : spare >= 0
            ? `, ${lasted(spare)} before its limit`
            : `, ${lasted(-spare)} after its limit`;
      const again = blocks.filter((block) => block.attempts.length > 1);
      const tries = again.length
        ? `${listed(again.map((b) => `${b.title} worked on try ${b.attempts.length}`))}.`
        : 'Every block worked on the first try.';
      const at = end === null ? '' : ` at ${clockWithSeconds(end, zone)}`;
      return `Ended${at}${after}${against}. ${tries}`;
    }
  }
}

/** When a run that is going should end, if it takes its usual time. */
export const expectedEnd = (run: RunBrief, usualSeconds: number | null) =>
  run.started_at && usualSeconds ? new Date(run.started_at).getTime() + usualSeconds * 1000 : null;

/** "99.4%", "97%", "0.012" */
export const metricText = (value: Metric['value'] | undefined, unit: Metric['unit']) =>
  typeof value === 'string' ? value : formatKpi(value, unit).replace(/\.0%$/, '%');

export function limitText({ at_least, at_most, unit }: Omit<Metric, 'value'>): string {
  const limits = [
    at_least === null ? '' : `at least ${metricText(at_least, unit)}`,
    at_most === null ? '' : `at most ${metricText(at_most, unit)}`,
  ].filter(Boolean);
  return limits.length ? limits.join(', ')[0].toUpperCase() + limits.join(', ').slice(1) : '';
}

export const isOutside = (
  value: Metric['value'] | undefined,
  { at_least, at_most }: Pick<Metric, 'at_least' | 'at_most'>
) =>
  typeof value === 'number' &&
  ((at_least !== null && value < at_least) || (at_most !== null && value > at_most));

/** The value of a setting as people read it. */
export function settingText({ unit }: Pick<Field, 'unit'>, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Nothing';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return dataWords(value) || 'Nothing';
  const text = typeof value === 'number' ? value.toLocaleString('en-US') : String(value);
  return unit ? `${text}${unit === '%' ? '' : ' '}${unit}` : text;
}

/** "Trial of version 3" */
export function modeWords({ mode, model_version }: Pick<Pipeline, 'mode' | 'model_version'>) {
  const version = model_version === null ? '' : `version ${model_version}`;
  if (mode === 'trial') return version ? `Trial of ${version}` : 'Trial';
  if (mode === 'production') return version ? `Production, ${version}` : 'Production';
  return version ? `By hand, ${version}` : '';
}

/** "3 Dec", or "3 Dec 2025" when the year is another one. */
export function dayWords(day: string): string {
  const today = dayOf(Date.now());
  return day.slice(0, 4) === today.slice(0, 4)
    ? shortDay(day)
    : `${shortDay(day)} ${day.slice(0, 4)}`;
}

/** "10 to 16 Nov" or "28 Nov to 3 Dec" */
export function daysWords(first: string, last: string): string {
  if (first === last) return dayWords(first);
  const start =
    first.slice(0, 7) === last.slice(0, 7) ? String(Number(first.slice(8))) : dayWords(first);
  return `${start} to ${dayWords(last)}`;
}

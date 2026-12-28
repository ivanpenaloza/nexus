import { clock, dayAndClock, dayOf, lasted, shortDay } from '../time';

import type { Pipeline, RunBrief } from '../types';

export const idOf = (pipeline: Pipeline) => `${pipeline.project}/${pipeline.key}`;
export const canEdit = (pipeline: Pipeline) => pipeline.role !== 'viewer';

/** "today, 09:00": a moment inside a sentence. */
export const inSentence = (moment: string, now: string) =>
  dayAndClock(moment, now).replace(/^(Today|Tomorrow|Yesterday)/, (word) => word.toLowerCase());

export function modeWords({ mode, model_version, schedule, starts_with }: Pipeline): string {
  if (starts_with) return 'Follows the data';
  if (mode === 'trial') return model_version ? `Trial of version ${model_version}` : 'Trial';
  if (mode === 'production')
    return model_version ? `Production, version ${model_version}` : 'Production';
  return schedule ? 'Manual and scheduled' : 'Manual';
}

export const goingRun = ({ recent }: Pipeline): RunBrief | undefined =>
  [...recent].reverse().find((run) => run.state === 'running' || run.state === 'queued');

export const isRunning = ({ recent }: Pipeline) => recent.some((run) => run.state === 'running');

/** When the next run starts, and what to know about it. */
export function nextRunWords(pipeline: Pipeline, now: string): { value: string; detail: string } {
  const { wanted, paused_by, paused_at, next_runs, schedule, finish_by } = pipeline;
  if (wanted !== 'on') {
    const run = goingRun(pipeline);
    const by = [paused_by && `by ${paused_by}`, paused_at && shortDay(dayOf(paused_at))];
    return {
      value: wanted === 'pausing' && run ? `None after run ${run.number}` : 'None, paused',
      detail: by.filter(Boolean).join(', '),
    };
  }
  if (pipeline.starts_with) return { value: 'None', detail: 'it follows its data' };
  if (!schedule) return { value: 'None', detail: 'starts only by hand' };
  if (!next_runs.length) return { value: 'Not known yet', detail: '' };
  return {
    value: dayAndClock(next_runs[0], now),
    detail: finish_by ? `must finish by ${finish_by}` : '',
  };
}

/** "Last 14 runs, 11 to 24 Dec" */
export function runsWords({ recent, runs_total }: Pipeline): string {
  if (!recent.length) return 'No runs yet';
  const days = recent.map((run) => run.as_of).sort();
  const [first, last] = [shortDay(days[0]), shortDay(days[days.length - 1])];
  const isSameMonth = days[0].slice(0, 7) === days[days.length - 1].slice(0, 7);
  const period =
    first === last ? last : `${isSameMonth ? Number(days[0].slice(8)) : first} to ${last}`;
  if (runs_total === 1) return `1 run, ${period}`;
  return `${runs_total > recent.length ? 'Last' : 'All'} ${recent.length} runs, ${period}`;
}

/** "Run 30, 24 Dec: finished, 1 min" */
export function runWords(run: RunBrief, seconds: number | null): string {
  const time = seconds === null ? '' : `, ${lasted(seconds)}`;
  const words: Record<RunBrief['state'], string> = {
    requested: 'asked for',
    queued: 'waiting for its turn',
    running: seconds === null ? 'running' : `running for ${lasted(seconds)}`,
    succeeded: `${run.is_late ? 'finished late' : 'finished'}${time}`,
    failed: `failed${run.failed_block ? ` in ${run.failed_block.title}` : ''}${time}`,
    stopped: `stopped${time}`,
    missed: 'missed',
  };
  return `Run ${run.number}, ${shortDay(run.as_of)}: ${words[run.state]}`;
}

const isAre = (count: number) => (count === 1 ? 'is' : 'are');
const wasWere = (count: number) => (count === 1 ? 'was' : 'were');

/** How things stand, in one sentence. `seenAt` is the last news when Airflow does not answer. */
export function summary(pipelines: Pipeline[], now: string, seenAt: string | null): string {
  const today = dayOf(now);
  const running = pipelines.filter(isRunning).length;
  const paused = pipelines.filter((p) => p.wanted === 'paused').length;
  const failed = pipelines.filter(
    ({ last_run }) =>
      last_run?.state === 'failed' && dayOf(last_run.finished_at ?? last_run.expected_at) === today
  ).length;
  const count = (n: number) => (n ? String(n) : 'none');
  if (seenAt) {
    return (
      `As of ${inSentence(seenAt, now)}, ${count(running)} ${wasWere(running)} running, ` +
      `${count(failed)} had failed and ${count(paused)} ${wasWere(paused)} paused.`
    );
  }
  const start = running ? String(running) : 'None';
  return (
    `${start} ${isAre(running)} running, ${count(failed)} failed today and ` +
    `${count(paused)} ${isAre(paused)} paused. Now ${clock(now)}, Mexico City time.`
  );
}

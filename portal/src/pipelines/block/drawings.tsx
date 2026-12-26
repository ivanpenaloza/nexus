import { formatCount } from '../../components/format';
import { BAR_COLORS } from '../marks';
import { clock, clockWithSeconds, lasted, minutes } from '../time';
import { Lane, stepOf, ticksOf } from './lane';

import type { Attempt, BlockProblem, BlockState } from '../types';
import type { Segment } from './lane';

const PART_COLORS = ['#A3003A', '#C2527A', '#7C6A73', '#B08A98', '#5F4B53'];
const SHARES = [0.001, 0.0025, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25];
const TIMES = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14_400, 21_600, 43_200,
];

export const percent = (share: number) => `${Number((share * 100).toFixed(1))}%`;

export const colorOf = (state: BlockState): string => {
  if (state === 'succeeded' || state === 'running' || state === 'stopped') return BAR_COLORS[state];
  return state === 'failed' ? BAR_COLORS.failed : BAR_COLORS.queued;
};

export type Measured = BlockProblem & { share: number; limit: number };
export const isMeasured = (problem: BlockProblem): problem is Measured =>
  problem.share !== null && problem.limit !== null;

/** How far the data was from the limit, and which parts it came from. */
export function LimitDrawing({ problem }: { problem: Measured }) {
  const { share, limit, rows } = problem;
  const step = stepOf(Math.max(share, limit) * 1.1, SHARES);
  const to = Math.min(1, Math.ceil((Math.max(share, limit) * 1.1) / step) * step);
  const all = problem.parts.reduce((sum, part) => sum + part.rows, 0);
  let from = 0;
  const segments: Segment[] = all
    ? problem.parts.map((part, i) => {
        const start = from;
        from += (part.rows / all) * share;
        return {
          from: start,
          to: from,
          color: PART_COLORS[i % PART_COLORS.length],
          title: `${part.label}, ${formatCount(part.rows)} rows`,
        };
      })
    : [{ from: 0, to: share, color: PART_COLORS[0], title: percent(share) }];
  const measure = problem.measure ?? 'Share of rows';
  const parts = problem.parts.map((part) => `${part.label} ${formatCount(part.rows)}`);
  return (
    <Lane
      title={rows === null ? measure : `${measure}, share of ${formatCount(rows)} rows`}
      about={`${measure}: ${percent(share)}. The limit is ${percent(limit)}. ${parts.join(', ')}`}
      from={0}
      to={to}
      ticks={ticksOf(to, step).map((at) => ({ at, text: percent(at) }))}
      segments={segments}
      allowedTo={limit}
      limit={{ at: limit, text: `Limit ${percent(limit)}` }}
      total={percent(share)}
      legend={parts.map((text, i) => ({
        color: PART_COLORS[i % PART_COLORS.length],
        text,
      }))}
    />
  );
}

/** The time of one try beside the usual time. */
export function TimeDrawing(props: {
  title: string;
  seconds: number;
  usual: number | null;
  state: BlockState;
}) {
  const { seconds, usual } = props;
  const most = Math.max(seconds, usual ?? 0, 1) * 1.15;
  const step = stepOf(most, TIMES);
  const to = Math.ceil(most / step) * step;
  const isLong = seconds / to > 0.16;
  return (
    <Lane
      title={props.title}
      about={`${lasted(seconds)}.${usual === null ? '' : ` It usually takes ${lasted(usual)}.`}`}
      from={0}
      to={to}
      ticks={ticksOf(to, step).map((at) => ({ at, text: minutes(at) }))}
      segments={[
        {
          from: 0,
          to: seconds,
          color: colorOf(props.state),
          text: minutes(seconds),
          title: lasted(seconds),
        },
      ]}
      total={isLong ? undefined : minutes(seconds)}
      limit={usual === null ? undefined : { at: usual, text: `Usually ${minutes(usual)}` }}
    />
  );
}

type Timed = Attempt & { started_at: string };

/** The tries that can stand beside each other in time. */
export function timedTries(tries: Attempt[]): Timed[] {
  const timed = tries.filter((one): one is Timed => one.started_at !== null);
  const isInOrder = timed.every(
    (one, i) => i === 0 || (timed[i - 1].finished_at ?? '~') <= one.started_at
  );
  return isInOrder ? timed : [];
}

/** The tries of a block and the waits between them, against the clock. */
export function TriesDrawing(props: { title: string; tries: Timed[]; now: number; zone: string }) {
  const { tries, zone } = props;
  const at = (moment: string) => new Date(moment).getTime() / 1000;
  const start = at(tries[0].started_at);
  const endOf = (one: Attempt) => (one.finished_at ? at(one.finished_at) : props.now / 1000);
  const end = endOf(tries[tries.length - 1]);
  const step = stepOf(end - start, TIMES);
  const from = Math.floor(start / step) * step;
  const to = Math.ceil(end / step) * step;
  const segments = tries.flatMap((one, i): Segment[] => {
    const began = at(one.started_at);
    const before = i ? endOf(tries[i - 1]) : began;
    const own: Segment = {
      from: began,
      to: endOf(one),
      color: colorOf(one.state),
      text: `Try ${one.attempt}`,
      title: `Try ${one.attempt}, ${lasted(endOf(one) - began)}`,
    };
    if (began - before < 1) return [own];
    const wait = lasted(began - before);
    return [
      { from: before, to: began, color: 'hatched', text: wait, title: `Wait of ${wait}` },
      own,
    ];
  });
  const words = step < 60 ? clockWithSeconds : clock;
  return (
    <Lane
      title={props.title}
      about={segments.map((segment) => segment.title).join('. ')}
      from={from}
      to={to}
      ticks={ticksOf(to - from, step).map((offset) => ({
        at: from + offset,
        text: words((from + offset) * 1000, zone),
      }))}
      segments={segments}
      legend={tries.map((one) => ({
        color: colorOf(one.state),
        text: `Try ${one.attempt}, ${lasted(endOf(one) - at(one.started_at))}`,
      }))}
    />
  );
}

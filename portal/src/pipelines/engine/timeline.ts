import { clock, clockWithSeconds } from '../time';

import type { BlockState, Engine, EngineBlock } from '../types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const STEPS = [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200, 86_400];
const MOST_TICKS = 6;

export const ms = (moment: string) => new Date(moment).getTime();

/** What the drawing shows, in milliseconds. */
export type Span = { from: number; to: number };
export type Tick = { at: number; label: string };

/** Something drawn on the places: a block, or in the long view a whole run. */
export type Bar = {
  id: string;
  /** Null when it belongs to a project the person is not in. */
  name: string | null;
  /** Any of its blocks, for its pipeline and its run. */
  block: EngineBlock;
  isRun: boolean;
  state: BlockState;
  places: number;
  from: number;
  to: number;
  /** The end it will have if it takes the usual time. */
  expected: number | null;
};
export type PlacedBar = Bar & { lane: number };

const stepOf = (length: number) =>
  1000 * (STEPS.find((step) => length / (step * 1000) <= MOST_TICKS) ?? STEPS[STEPS.length - 1]);

export const position = (at: number, { from, to }: Span) => ((at - from) / (to - from)) * 100;

export function ticksOf(span: Span): Tick[] {
  const step = stepOf(span.to - span.from);
  const label = step < MINUTE ? clockWithSeconds : clock;
  const ticks: Tick[] = [];
  for (let at = Math.ceil(span.from / step) * step; at < span.to; at += step) {
    ticks.push({ at, label: label(at) });
  }
  return ticks;
}

export const isSameRun = (a: EngineBlock, b: EngineBlock) =>
  a.project !== null && a.project === b.project && a.pipeline === b.pipeline && a.run === b.run;

/** Every block that has started, those that ended and those that run. `seen` is the last news. */
export function blockBars(engine: Engine, seen: number): Bar[] {
  return [...engine.recent, ...engine.running].flatMap((block, i) => {
    if (!block.started_at) return [];
    const from = ms(block.started_at);
    const isGoing = !block.finished_at;
    const usual = block.usual_seconds;
    return {
      id: `${block.pipeline ?? 'other'}/${block.run ?? i}/${block.block ?? i}/${from}`,
      name: block.title,
      block,
      isRun: false,
      state: block.state,
      places: block.places,
      from,
      to: Math.max(from, block.finished_at ? ms(block.finished_at) : seen),
      expected: isGoing && usual !== null ? from + usual * 1000 : null,
    };
  });
}

/** The blocks of each run as one bar, for the long view. */
export function runBars(blocks: Bar[]): Bar[] {
  const runs: Bar[][] = [];
  for (const bar of blocks) {
    const same = runs.find(([first]) => isSameRun(first.block, bar.block));
    if (same) same.push(bar);
    else runs.push([bar]);
  }
  return runs.map((bars) => {
    const [first] = bars;
    const last = bars.reduce((a, b) => (b.to >= a.to ? b : a));
    const isOne = (state: BlockState) => bars.some((bar) => bar.state === state);
    return {
      ...first,
      name: first.block.pipeline_name,
      isRun: true,
      state: isOne('running') ? 'running' : isOne('failed') ? 'failed' : last.state,
      places: mostInUse(bars),
      from: Math.min(...bars.map((bar) => bar.from)),
      to: last.to,
      expected: bars.reduce<number | null>(
        (end, b) => Math.max(end ?? 0, b.expected ?? 0) || null,
        null
      ),
    };
  });
}

/** The most places that were taken at the same moment. */
export function mostInUse(bars: Bar[]): number {
  const inUseAt = (moment: number) =>
    bars.reduce((sum, b) => sum + (b.from <= moment && moment < b.to ? b.places : 0), 0);
  return Math.max(0, ...bars.map((bar) => inUseAt(bar.from)));
}

/** Gives each bar its places in the drawing, the lowest that are free. */
export function placed(bars: Bar[], total: number): PlacedBar[] {
  const freeFrom = new Array<number>(Math.max(1, total)).fill(-Infinity);
  return [...bars]
    .sort((a, b) => a.from - b.from || b.places - a.places)
    .map((bar) => {
      const places = Math.min(bar.places, freeFrom.length);
      let lane = 0;
      const isFree = (first: number) =>
        freeFrom.slice(first, first + places).every((end) => end <= bar.from);
      while (lane < freeFrom.length - places && !isFree(lane)) lane += 1;
      freeFrom.fill(bar.to, lane, lane + places);
      return { ...bar, places, lane };
    });
}

/** Down to a whole minute, or to a whole step when the time is long. */
function roundedDown(from: number, now: number): number {
  const step = Math.max(MINUTE, stepOf(now - from));
  return Math.floor(from / step) * step;
}

/**
 * Where the drawing can start: with the run that is going (or the last one), and with the oldest
 * block Nexus still tells about. One start when both are nearly the same.
 */
export function startsOf(blocks: Bar[], now: number): number[] {
  if (!blocks.length) return [roundedDown(now - HOUR, now)];
  const newest = blocks.reduce((a, b) => {
    if ((a.state === 'running') !== (b.state === 'running')) return a.state === 'running' ? a : b;
    return b.to > a.to ? b : a;
  });
  const near = blocks.filter((bar) => bar === newest || isSameRun(bar.block, newest.block));
  const [short, long] = [near, blocks].map((bars) =>
    roundedDown(Math.min(...bars.map((bar) => bar.from)), now)
  );
  return now - long < 2 * (now - short) ? [long] : [short, long];
}

/** Leaves room after the present for what is expected. */
export function spanFrom(from: number, now: number, expectedEnds: number[]): Span {
  const past = Math.max(now - from, MINUTE);
  const latest = Math.max(now, ...expectedEnds);
  // What is expected may take at most half as much room as what already happened.
  return {
    from,
    to: Math.max(now + past * 0.12, Math.min(latest + past * 0.04, now + past * 0.5)),
  };
}

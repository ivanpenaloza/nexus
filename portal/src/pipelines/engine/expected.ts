import { clockWithSeconds, clock } from '../time';
import { isSameRun, ms } from './timeline';

import type { Engine, EngineBlock } from '../types';

/** The end of a running block if it takes the usual time; null when that is not known or past. */
export function endOf(block: EngineBlock, now: number): number | null {
  if (!block.started_at || block.usual_seconds === null) return null;
  const end = ms(block.started_at) + block.usual_seconds * 1000;
  return end > now ? end : null;
}

export const about = (moment: number, now: number) =>
  Math.abs(moment - now) < 3_600_000 ? clockWithSeconds(moment) : clock(moment);

/** The blocks that must end first, as far as is known: those of the same run. */
export const before = (block: EngineBlock, engine: Engine) =>
  engine.running.filter((other) => isSameRun(other, block));

/** Where a waiting block would run. Only told when a single block of its run goes before it. */
export function turnOf(block: EngineBlock, engine: Engine, now: number) {
  const [first, ...others] = before(block, engine);
  const isNext = engine.waiting.find((other) => isSameRun(other, block)) === block;
  if (block.state !== 'waiting' || !first || others.length || !isNext) return null;
  const from = endOf(first, now);
  return from === null ? null : { from, to: from + (block.usual_seconds ?? 0) * 1000 };
}

export const places = (count: number) => `${count}\u00a0${count === 1 ? 'place' : 'places'}`;
export const memory = (count: number, mb: number) =>
  `${(count * mb).toLocaleString('en-US')}\u00a0MB`;

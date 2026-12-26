import { planOf } from './plan';
import { stepFor } from './scale';

import type { Connection, RunBlock } from '../types';
import type { Expected } from './plan';

export type PieceKind = 'done' | 'failed' | 'stopped' | 'wait' | 'running' | 'expected';
/** Moments in milliseconds. */
export type Piece = { from: number; to: number; kind: PieceKind };

const at = (moment: string) => new Date(moment).getTime();

/** What a block did over time: its tries and the waits between them. */
export function piecesOf(block: RunBlock, now: number): Piece[] {
  const pieces: Piece[] = [];
  let ended: number | null = null;
  for (const one of block.attempts) {
    if (!one.started_at) continue;
    const from = at(one.started_at);
    if (ended !== null && from > ended) pieces.push({ from: ended, to: from, kind: 'wait' });
    const isGoing = !one.finished_at;
    const to = one.finished_at ? at(one.finished_at) : Math.max(now, from);
    const kind = isGoing
      ? 'running'
      : one.state === 'succeeded'
        ? 'done'
        : one.state === 'stopped'
          ? 'stopped'
          : 'failed';
    pieces.push({ from, to, kind });
    ended = isGoing ? null : to;
  }
  const next = nextStart(block, now);
  if (next !== null && ended !== null && next > ended)
    pieces.push({ from: ended, to: next, kind: 'wait' });
  return pieces;
}

/** When a block that failed is tried again; null when it does not wait for that. */
const nextStart = (block: RunBlock, now: number) =>
  block.state === 'retrying' ? (block.retry_at ? at(block.retry_at) : now) : null;

/** Where the blocks that have not ended should be, if all take their usual time. */
export function expectedOf(
  blocks: RunBlock[],
  connections: Connection[],
  start: number,
  now: number
): Map<string, Piece> {
  const known: Expected = new Map();
  for (const block of blocks) {
    if (!block.started_at) continue;
    const next = nextStart(block, now);
    const from = ((next ?? at(block.started_at)) - start) / 1000;
    const usual = from + (block.usual_seconds ?? 0);
    const to = block.finished_at
      ? (at(block.finished_at) - start) / 1000
      : Math.max(usual, (now - start) / 1000);
    known.set(block.id, { from, to });
  }
  const plan = planOf(blocks, connections, known);
  const expected = new Map<string, Piece>();
  for (const block of blocks) {
    const place = plan.get(block.id);
    if (!place || block.finished_at || place.to <= place.from) continue;
    const isGoing = block.started_at && nextStart(block, now) === null;
    const from = isGoing ? now : start + place.from * 1000;
    const to = start + place.to * 1000;
    if (to > from) expected.set(block.id, { from, to, kind: 'expected' });
  }
  return expected;
}

export type Axis = { from: number; to: number; ticks: number[]; hasSeconds: boolean };

/** Clock times that divide the run in a few equal parts. */
export function axisOf(from: number, to: number): Axis {
  const step = stepFor(Math.max(1, (to - from) / 1000), 5) * 1000;
  const first = Math.floor(from / step) * step;
  const count = Math.max(1, Math.ceil((to - first) / step));
  return {
    from: first,
    to: first + count * step,
    ticks: Array.from({ length: count + 1 }, (_, i) => first + i * step),
    hasSeconds: step < 60_000,
  };
}

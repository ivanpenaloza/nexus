import { expect, it } from 'vitest';

import { ENGINE, NOW } from '../../__tests__/samples';
import { blockBars, ms, mostInUse, placed, runBars, startsOf, ticksOf } from '../timeline';

import type { Engine } from '../../types';

const now = ms(NOW);
const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();

it('never draws two blocks on the same place at the same time', () => {
  const bars = placed(blockBars(ENGINE, now), 3);
  for (const a of bars) {
    for (const b of bars) {
      const meet = a !== b && a.from < b.to && b.from < a.to;
      if (meet) expect(a.lane + a.places <= b.lane || b.lane + b.places <= a.lane).toBe(true);
    }
  }
  expect(mostInUse(bars)).toBe(2);
});

it('offers a longer view only when something ran much earlier, and draws whole runs in it', () => {
  expect(startsOf(blockBars(ENGINE, now), now)).toHaveLength(1);

  const [block] = ENGINE.recent;
  const earlier = { ...block, run: 29, started_at: at(-14_000), finished_at: at(-13_000) };
  const engine: Engine = { ...ENGINE, recent: [earlier, ...ENGINE.recent] };
  const blocks = blockBars(engine, now);
  const [short, long] = startsOf(blocks, now);
  expect(new Date(short).toISOString()).toBe('2026-12-24T15:00:00.000Z');
  expect(long).toBeLessThanOrEqual(ms(earlier.started_at));
  expect(runBars(blocks).map((bar) => bar.state)).toEqual(['succeeded', 'running']);
});

it('keeps a few times on the axis for a minute and for a day', () => {
  for (const length of [60_000, 600_000, 3_600_000, 86_400_000]) {
    const ticks = ticksOf({ from: now - length, to: now });
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.length).toBeLessThan(8);
  }
});

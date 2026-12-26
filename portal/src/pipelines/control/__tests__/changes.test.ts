import { expect, it } from 'vitest';

import { DETAIL, FAILED_RUN, LIVE_RUN } from '../../__tests__/samples';
import { canSkip, planAgain, planMark, planStop } from '../changes';

import type { Plan } from '../changes';

const { connections } = DETAIL;
const wordsOf = (plan: Plan) =>
  Object.fromEntries(plan.rows.map(({ block, after }) => [block.id, after.word]));

it('stops only what runs, and keeps what has finished', () => {
  expect(wordsOf(planStop(LIVE_RUN))).toMatchObject({
    extract: 'Kept',
    evaluate: 'Stops now',
    check_limits: 'Will not run',
  });
});

it('runs a block again with all that come after it', () => {
  const plan = planAgain(FAILED_RUN, connections, 'extract');
  expect(plan.problem).toBeUndefined();
  expect(wordsOf(plan)).toMatchObject({
    extract: 'Runs again, try 2',
    check_limits: 'Runs, try 1',
  });
});

it('does not start from a block whose files are missing', () => {
  const plan = planAgain(FAILED_RUN, connections, 'features');
  expect(plan.problem).toBeDefined();
  expect(wordsOf(plan).features).toBe('Cannot run');
});

it('warns that the next block fails when a block without a file is marked as finished', () => {
  const plan = planMark(FAILED_RUN, connections, 'succeeded', 'extract');
  expect(wordsOf(plan).features).toBe('Runs, then fails');
  expect(plan.run?.mark).toBe('failed');
});

it('skips only a block that has not started', () => {
  const ids = LIVE_RUN.blocks.filter(canSkip).map((block) => block.id);
  expect(ids).toEqual(['check_limits']);
  expect(planMark(LIVE_RUN, connections, 'skipped', 'extract').problem).toBeDefined();
});

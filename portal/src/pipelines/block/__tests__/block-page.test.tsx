import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';

import { GOOD_BLOCK, run, runDetail } from '../../__tests__/samples';
import { open, setUpStory } from '../../control/__tests__/open';

setUpStory();

const FAILED = 'branch-applications/runs/22/extract';
const GOOD = 'card-default-daily/runs/29/evaluate';

it('says which limit stopped the block, and leads to running it again', async () => {
  open(FAILED);
  expect(await screen.findByText(/are 17.6%, and the limit is 5%/)).toBeDefined();
  expect(screen.getByRole('link', { name: /^Run again/ }).getAttribute('href')).toMatch(
    /\/branch-applications\/control\?run=22&block=extract&do=again$/
  );
});

it('filters the log by level and finds words in it', async () => {
  open(FAILED);
  const log = within(await screen.findByRole('tabpanel'));
  expect(await log.findByText(/Reading the statements/)).toBeDefined();

  await userEvent.type(log.getByLabelText('Search this log'), 'rows');
  expect(log.getByRole('status').textContent).toMatch(/^1 of \d$/);
  await userEvent.clear(log.getByLabelText('Search this log'));

  await userEvent.selectOptions(log.getByLabelText('Lines to show'), 'Errors only');
  expect(log.queryByText(/Reading the statements/)).toBeNull();
  expect(log.getByText(/712 of 4,046 rows/)).toBeDefined();
});

it('shows the first rows to an editor', async () => {
  open(GOOD, withTable);
  await userEvent.click(await screen.findByRole('tab', { name: 'Data in and out' }));
  await userEvent.click(await screen.findByRole('button', { name: /See the first rows/ }));
  expect(await screen.findByText('SMP-2609-000001')).toBeDefined();
});

it('shows a viewer the columns but not the rows, and nothing to change', async () => {
  open(GOOD, (path, method, usual) =>
    path.endsWith('/card-default-daily')
      ? { ...(usual as object), role: 'viewer' }
      : withTable(path, method, usual)
  );
  await userEvent.click(await screen.findByRole('tab', { name: 'Data in and out' }));
  expect(await screen.findByText(/Columns of scores: 1/)).toBeDefined();
  expect(screen.queryByRole('button', { name: /See the first rows/ })).toBeNull();
  expect(screen.queryByRole('link', { name: /Run again|Mark as/ })).toBeNull();
});

it('links to the evaluation the block saved', async () => {
  open(GOOD, (path, _, usual) =>
    path.includes('/blocks/evaluate') && !path.includes('/log')
      ? { ...(usual as object), evaluation: 12 }
      : undefined
  );
  const links = await screen.findAllByRole('link', { name: /evaluation/i });
  expect(links[0].getAttribute('href')).toMatch(/\/evaluations\/12$/);
});

it('explains a block of a missed run', async () => {
  const missed = run(30, '2026-12-24', 9, 'missed');
  open('card-default-daily/runs/30/evaluate', (path) => {
    if (path.includes('/log')) return undefined;
    if (path.endsWith('/runs/30')) return runDetail(missed);
    if (!path.includes('/runs/30/blocks/')) return undefined;
    const block = runDetail(missed).blocks[4];
    return { ...GOOD_BLOCK, run: missed, block, attempt: 0, metrics: [], comparison: [] };
  });
  expect(await screen.findByText(/because the run was missed/)).toBeDefined();
  expect(screen.getByText(/this block never started/)).toBeDefined();
});

/** Gives the block a table to look into. */
function withTable(path: string, _: string, usual: unknown) {
  if (!path.includes('/blocks/evaluate') || /\/(log|table)/.test(path)) return undefined;
  const columns = [{ name: 'account_id', type: 'str', missing: 0 }];
  const table = { ...GOOD_BLOCK.inputs[0], name: 'scores', from: null, columns };
  return { ...(usual as object), outputs: [table] };
}

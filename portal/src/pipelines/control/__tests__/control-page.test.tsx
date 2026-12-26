import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';

import { DOWN, LIVE_RUN, runDetail, RUNS } from '../../__tests__/samples';
import { open, setUpStory } from './open';

setUpStory();

const DAILY = 'card-default-daily';
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const isDetail = (path: string, key = DAILY) => path.endsWith(`/pipelines/${key}`);

it('starts a run with only the settings that were changed, and shows it', async () => {
  const asked = runDetail({ ...RUNS[29], number: 31, state: 'requested', started_at: null });
  const sent = open(`${DAILY}/control`, (path, method) =>
    method === 'POST' || path.endsWith('/runs/31') ? asked : undefined
  );
  const limit = await screen.findByLabelText(/Rows without a state/);
  expect(screen.getByText(/when run 30 ends. One run at a time./)).toBeDefined();

  fireEvent.change(limit, { target: { value: '8' } });
  expect(screen.getByText('Rows without a state, at most: 8%, not 5%.')).toBeDefined();
  await userEvent.click(await button('Start a run'));

  expect(await screen.findByRole('heading', { name: /Run 31 of/ })).toBeDefined();
  expect(sent).toEqual([
    {
      key: `POST ${DAILY}/runs`,
      body: { as_of: '2026-12-24', note: '', settings: { extract: { max_no_state: 8 } } },
    },
  ]);
});

it('does not start with a number outside its limits', async () => {
  open(`${DAILY}/control`);
  fireEvent.change(await screen.findByLabelText(/Rows without a state/), {
    target: { value: '500' },
  });
  expect(await button('Start a run')).toHaveProperty('disabled', true);
});

it('turns a paused pipeline on before it asks for the run', async () => {
  const sent = open('card-default-training/control', (_, method) =>
    method === 'GET' ? undefined : { ...LIVE_RUN, number: 1 }
  );
  await userEvent.click(await button('Start run 1'));
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent.map(({ key }) => key)).toEqual([
    'PUT card-default-training/wanted',
    'POST card-default-training/runs',
  ]);
});

it('lists which past days will run', async () => {
  open(`${DAILY}/control?do=past&first=2026-11-23&last=2026-11-25`);
  expect(await button('Start 2 runs')).toBeDefined();
  expect(screen.getByText(/On a separate copy of the pipeline/)).toBeDefined();
});

it('marks only with a written reason', async () => {
  const sent = open(`${DAILY}/control?run=30&block=check_limits&do=mark`, (_, method) =>
    method === 'POST' ? LIVE_RUN : undefined
  );
  const dialog = within(await screen.findByRole('dialog'));
  const confirm = () => dialog.getByRole('button', { name: /^Mark/ });
  expect(confirm()).toHaveProperty('disabled', true);

  await userEvent.type(dialog.getByRole('textbox'), 'Not needed today');
  await userEvent.click(confirm());
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].body).toMatchObject({
    block: 'check_limits',
    state: 'skipped',
    reason: 'Not needed today',
  });
});

it('says that a run Airflow does not have is made anew, and then shows the new one', async () => {
  const made = runDetail({ ...RUNS[28], number: 31, state: 'requested' });
  const old = runDetail(RUNS[28], {
    can: { stop: false, again: false, again_as_new: true, mark: false },
  });
  open(`${DAILY}/control?run=29&do=again`, (path, method) => {
    if (method === 'POST' || path.endsWith('/runs/31')) return made;
    return path.endsWith('/runs/29') ? old : undefined;
  });
  expect(await screen.findByText('This makes a new run.')).toBeDefined();
  await userEvent.click(await button('Make a new run'));
  expect(await screen.findByRole('heading', { name: /Run 31 of/ })).toBeDefined();
});

it('lets a viewer look and change nothing', async () => {
  open(`${DAILY}/control?run=30&do=stop`, (path, _, usual) =>
    isDetail(path) ? { ...(usual as object), role: 'viewer' } : undefined
  );
  expect(await screen.findByRole('heading', { name: /Run 30 of/ })).toBeDefined();
  expect(screen.getByText(/You are a viewer/)).toBeDefined();
  expect(screen.queryByRole('dialog')).toBeNull();
  for (const name of ['Start a run', 'Stop run', 'Mark as']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
});

it('saves a run for later, and stops nothing, while Airflow does not answer', async () => {
  open(`${DAILY}/control`, (path, _, usual) =>
    isDetail(path) ? { ...(usual as object), engine: DOWN } : undefined
  );
  expect(await button('Stop run')).toHaveProperty('disabled', true);
  expect(await button('Save, and start later')).toHaveProperty('disabled', false);
});

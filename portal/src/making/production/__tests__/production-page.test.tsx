import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { open } from '../../../data/__tests__/open';
import { PROJECT } from '../../../data/__tests__/samples';
import { monthWords, recordsWords } from '../words';
import { PRODUCTION } from './samples';

import type { Answer } from '../../../data/__tests__/open';
import type { Production } from '../../types';

const plotly = vi.hoisted(() => ({ react: vi.fn(), purge: vi.fn() }));
vi.mock('plotly.js-dist-min', () => ({ default: plotly }));

const API = `/api/projects/${PROJECT}/models/card-default`;

function openPage(
  production: Partial<Production> = {},
  options: { role?: string; answers?: Record<string, Answer> } = {}
) {
  return open(`/p/${PROJECT}/models/card-default/production`, {
    role: options.role ?? 'owner',
    answers: {
      [`GET ${API}/production`]: { body: { ...PRODUCTION, ...production } },
      ...options.answers,
    },
  });
}
const card = (name: string | RegExp) => screen.findByRole('region', { name });
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  plotly.react.mockClear();
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email: 'lucia@nexus.example', token: 'session-token' })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.pushState({}, '', '/');
});

it('shows the version in production, how good it is, and the way back', async () => {
  openPage();
  const version = within(await card(/^Version 2/));
  expect(version.getByText('1 Jul to 30 Nov 2025, 5,000 records')).toBeDefined();
  const results = within(await card('Results of version 2'));
  expect(results.getByText('80.3%')).toBeDefined();
  expect(results.getByText('45.4%')).toBeDefined();
  expect(results.queryByText('60.6%')).toBeNull();
  expect(results.getByRole('link', { name: 'August, evaluation 11' }).getAttribute('href')).toBe(
    `/p/${PROJECT}/evaluations/11`
  );
  const back = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
  expect(back.getByRole('link', { name: 'Cards' })).toBeDefined();
});

it('puts another version in production only after a yes, and asks for everything again', async () => {
  const sent = openPage({}, { answers: { [`PUT ${API}/versions/3/stage`]: { body: {} } } });
  await userEvent.click(await screen.findByRole('button', { name: 'Put version 3 in production' }));
  expect(sent).toHaveLength(0);
  expect(
    screen.getByText('Put version 3 in production? From now on it gives the scores.')
  ).toBeDefined();
  const asked = () =>
    vi.mocked(fetch).mock.calls.filter(([path]) => path === `${API}/production`).length;
  const before = asked();
  await userEvent.click(button('Yes, change it'));
  await waitFor(() => expect(asked()).toBeGreaterThan(before));
  expect(sent[0]).toMatchObject({ method: 'PUT', body: { stage: 'production' } });
  expect(screen.queryByRole('button', { name: 'Yes, change it' })).toBeNull();
});

it('goes back to an earlier version, and says when it was not measured or was refused', async () => {
  const refused = { detail: { error: 'forbidden', message: 'Someone else must approve it.' } };
  openPage({}, { answers: { [`PUT ${API}/versions/1/stage`]: { status: 403, body: refused } } });
  await userEvent.click(await screen.findByRole('button', { name: 'Go back to version 1' }));
  expect(screen.getByText(/Nobody has measured this version/)).toBeDefined();
  await userEvent.click(button('Yes, change it'));
  expect(await screen.findByText('Someone else must approve it.')).toBeDefined();
});

it('lets an editor ask an owner, and shows who asked', async () => {
  const [candidate, ...rest] = PRODUCTION.versions;
  const asked = { by: 'lucia@nexus.example', of: 'ana@nexus.example', at: '2026-09-01T15:00:00Z' };
  const sent = openPage(
    { versions: [{ ...candidate, asked }, ...rest] },
    {
      role: 'editor',
      answers: {
        [`GET /api/projects/${PROJECT}/members`]: {
          body: [
            { email: 'lucia@nexus.example', role: 'editor' },
            { email: 'ana@nexus.example', role: 'owner' },
            { email: 'marco@nexus.example', role: 'owner' },
          ],
        },
        [`POST ${API}/versions/3/ask`]: { body: PRODUCTION },
      },
    }
  );
  expect(
    await screen.findByText(/^lucia@nexus.example asked ana@nexus.example to put it/)
  ).toBeDefined();
  await userEvent.click(await screen.findByRole('button', { name: /^Ask for version 3/ }));
  const owner = await screen.findByLabelText('Owner');
  expect(within(owner).getAllByRole('option')).toHaveLength(2);
  await userEvent.selectOptions(owner, 'marco@nexus.example');
  await userEvent.click(button('Ask'));
  await waitFor(() => expect(sent[0]?.body).toEqual({ owner: 'marco@nexus.example' }));
});

it('only shows, to someone who can only look', async () => {
  openPage({}, { role: 'viewer' });
  await card(/^Version 2/);
  for (const name of [/in production$/, /^Go back/, 'Score all customers now', 'Train a model']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
  await userEvent.click(button('One customer, with the API'));
  expect(screen.getByText(/only for the editors and owners/)).toBeDefined();
});

it('draws each version with all the months in order, and the limit', async () => {
  openPage();
  await screen.findByRole('img', { name: 'AUC of each month, versions 2, 3' });
  await waitFor(() => expect(plotly.react).toHaveBeenCalled());
  const [, traces] = plotly.react.mock.calls.at(-1) as [unknown, Record<string, unknown>[]];
  expect(traces.map(({ name, x, y }) => ({ name, x, y }))).toEqual([
    { name: 'Version 2', x: ['Jun', 'Aug'], y: [0.794, 0.803] },
    { name: 'Version 3', x: ['Jun', 'Aug'], y: [null, 0.808] },
    { name: 'Limit', x: ['Jun', 'Aug'], y: [0.75, 0.75] },
  ]);
  expect(screen.getByText('24,000 records in each month.')).toBeDefined();
});

it('scores all the customers, and says where the scores are', async () => {
  const sent = openPage(
    {},
    { answers: { [`POST ${API}/scorings`]: { status: 201, body: PRODUCTION.scorings[0] } } }
  );
  const last = within(await screen.findByRole('list', { name: 'Last times' }));
  expect(last.getByText(/24,000 customers as they were on 31 Aug 2026/)).toBeDefined();
  expect(last.getByText(/card-default-predictions/)).toBeDefined();
  await userEvent.click(button('Score all customers now'));
  await waitFor(() => expect(sent[0]?.body).toEqual({ version: 2 }));
});

it('asks for the score of one customer, and shows the real question and answer', async () => {
  const answer = {
    customer: 'c-7f3a',
    version: 2,
    probability: 0.0712,
    day: '2026-08-31',
    seconds: 0.04,
  };
  const sent = openPage(
    {},
    {
      answers: {
        [`POST ${API}/score/some-customer`]: { body: { customer: 'c-7f3a' } },
        [`POST ${API}/score`]: { body: answer },
      },
    }
  );
  await card(/^Version 2/);
  await userEvent.click(button('One customer, with the API'));
  expect(button('Ask for the score').hasAttribute('disabled')).toBe(true);
  await userEvent.click(button('Use one that exists'));
  await waitFor(() =>
    expect(screen.getByLabelText<HTMLInputElement>('Customer').value).toBe('c-7f3a')
  );
  await userEvent.click(button('Ask for the score'));
  const said = await screen.findByRole('group', { name: 'The answer' });
  expect(JSON.parse(said.textContent ?? '')).toEqual(answer);
  expect(sent.at(-1)).toMatchObject({
    path: `${API}/score`,
    body: { customer: 'c-7f3a', version: 2 },
  });
  const question = screen.getByRole('group', { name: 'What is asked' });
  expect(question.textContent).toContain(`POST ${API}/score`);
  expect(screen.getByText('7.1%')).toBeDefined();
  await userEvent.type(screen.getByLabelText('Customer'), 'x');
  expect(screen.queryByRole('group', { name: 'The answer' })).toBeNull();
});

it('marks the features that changed too much, also for another version', async () => {
  const shift = { ...PRODUCTION.shift!, version: 3, features: [{ name: 'income', shift: 0.004 }] };
  openPage(
    {},
    { answers: { [`GET ${API}/production?version=3`]: { body: { ...PRODUCTION, shift } } } }
  );
  const changes = await screen.findByRole('list', { name: 'Change of each feature' });
  const [first, second] = within(changes).getAllByRole('listitem');
  expect(within(first).getByRole('img', { name: 'Look at this feature' })).toBeDefined();
  expect(first.textContent).toContain('0.170');
  expect(within(second).queryByRole('img')).toBeNull();
  await userEvent.click(button('Version 3'));
  expect(await screen.findByText('income')).toBeDefined();
});

it('works with versions that were not made in the editor', async () => {
  openPage({
    ...{ live: 1, shift: null, no_shift: 'Nobody wrote what version 1 learned from.' },
    ...{ months: [], can_score: null, no_score: 'Version 1 is scored by its pipeline.' },
    ...{ pipeline: { key: 'daily', name: 'Daily scores' }, scorings: [] },
  });
  expect(within(await card(/^Version 1/)).getByText('Nobody wrote it down')).toBeDefined();
  expect(screen.getByText('Nobody wrote what version 1 learned from.')).toBeDefined();
  expect(screen.getByText(/No evaluation says from which month/)).toBeDefined();
  expect(screen.getByRole('link', { name: 'Daily scores' }).getAttribute('href')).toBe(
    `/p/${PROJECT}/pipelines/daily`
  );
  expect(screen.queryByRole('button', { name: 'Score all customers now' })).toBeNull();
  await userEvent.click(button('One customer, with the API'));
  expect(screen.getByText('Version 1 is scored by its pipeline.')).toBeDefined();
});

it('says that Nexus scores by itself, only when it does', async () => {
  openPage();
  await card(/^Version 2/);
  expect(screen.queryByText(/Nexus does it by itself/)).toBeNull();
  cleanup();
  openPage({ scores_by_itself: true, pipeline: { key: 'daily', name: 'Daily scores' } });
  expect(await screen.findByText(/by itself each time that new features arrive/)).toBeDefined();
  expect(screen.queryByText('Daily scores')).toBeNull(); // it scores with another version
});

it('says why Nexus stopped scoring with the version in production', async () => {
  const stopped = 'Card features no longer has bureau_score, and this version learned with it.';
  const pipeline = { key: 'daily', name: 'Daily scores' };
  openPage({ stopped, can_score: null, no_score: stopped, pipeline });
  const said = (await screen.findAllByRole('alert')).map((one) => one.textContent);
  expect(said).toContain(`Nexus stopped scoring with version 2. ${stopped}`);
  expect(screen.queryByText(stopped)).toBeNull(); // only once
  expect(screen.queryByText('Daily scores')).toBeNull(); // it scores with another version
  expect(screen.queryByText(/Nexus does it by itself/)).toBeNull();
});

it('says what to do when nothing is in production, and when there are no versions', async () => {
  openPage(
    { live: null },
    { answers: { [`GET ${API}/production?version=3`]: { body: PRODUCTION } } }
  );
  await card('No version in production');
  expect(button('Put version 3 in production')).toBeDefined();
  expect(screen.getByText(/version 2, which is not in production/)).toBeDefined();
  cleanup();
  openPage({ live: null, versions: [], can_score: null });
  expect(await screen.findByText('No versions yet')).toBeDefined();
});

it('shows why it could not be opened', async () => {
  const body = { detail: { error: 'not-found', message: 'This project has no such model.' } };
  openPage({}, { answers: { [`GET ${API}/production`]: { status: 404, body } } });
  expect(await screen.findByText('This project has no such model.')).toBeDefined();
});

it('reads months and counts records', () => {
  expect(monthWords('2026-08')).toBe('Aug 2026');
  expect(monthWords('2026-08-31')).toBe('Aug 2026');
  const point = { month: '2026-08', auc: 0.8, evaluation: 1 };
  expect(
    recordsWords([
      { ...point, rows: 900 },
      { ...point, rows: 1200 },
    ])
  ).toBe('900 to 1,200 records in each month.');
});

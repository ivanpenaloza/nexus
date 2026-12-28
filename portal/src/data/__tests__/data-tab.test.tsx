import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../access/constants';
import { open } from './open';
import { ACCOUNTS, ACCOUNTS_DETAIL, FEATURES, PROJECT, RULES, TABLES } from './samples';

import type { Table } from '../types';

const TAB = `/p/${PROJECT}?tab=data`;
const API = `/api/projects/${PROJECT}`;
const only = (...tables: Table[]) => ({
  [`GET ${API}/datasets`]: { body: { ...TABLES, tables } },
});
const card = (name: string) => screen.findByRole('group', { name });

beforeEach(() => {
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email: 'lucia@nexus.example', token: 'session-token' })
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.pushState({}, '', '/');
});

it('shows the three levels with their buckets, and each table in its own', async () => {
  open(TAB);
  const accounts = await card('Card accounts');
  for (const [level, about] of [
    ['Bronze', 'As it arrived'],
    ['Silver', 'Clean'],
    ['Gold', 'Ready to use'],
  ]) {
    expect(screen.getByRole('heading', { name: `${level} ${about}` })).toBeDefined();
    expect(screen.getByText(`acme-nexus-local-${level.toLowerCase()}`)).toBeDefined();
  }
  const link = within(accounts).getByRole('link', { name: 'Card accounts' });
  expect(link.getAttribute('href')).toBe(`/p/${PROJECT}/data/card-accounts`);
  expect(accounts.textContent).toContain('24,000 rows');
  expect(accounts.textContent).toContain('23,588 rows');
  expect(within(accounts).getByText('412 bad rows in quarantine')).toBeDefined();
  expect(within(accounts).getByText('31 Jan to 31 Aug 2026')).toBeDefined();
  const gold = await card('Card features');
  expect(within(gold).getByText('From Card accounts and Credit bureau')).toBeDefined();
  expect(screen.getByText(/not a level of the medallion/)).toBeDefined();
  expect(screen.getByRole('table', { name: 'Training sets' })).toBeDefined();
});

it('says in plain words how each table is', async () => {
  open(TAB, {
    answers: only(
      { ...ACCOUNTS, key: 'a', name: 'A', state: 'moving' },
      { ...ACCOUNTS, key: 'b', name: 'B', state: 'paused' },
      {
        ...ACCOUNTS,
        ...{ key: 'c', name: 'C', state: 'stopped', problem: 'The file has no rows.' },
        levels: { ...ACCOUNTS.levels, bronze: { ...ACCOUNTS.levels.bronze!, number: 3 } },
      },
      { ...ACCOUNTS, key: 'd', name: 'D', state: 'empty', levels: { bronze: null, silver: null } },
      { ...FEATURES, key: 'e', name: 'E', state: 'moving' }
    ),
  });
  expect(within(await card('A')).getByText('Being cleaned')).toBeDefined();
  const paused = within(await card('B')).getByRole('link', { name: 'Clean new files' });
  expect(paused.getAttribute('href')).toBe(`/p/${PROJECT}/pipelines/clean-new-files`);
  const stopped = await card('C');
  expect(within(stopped).getByText('The file has no rows.')).toBeDefined();
  expect(stopped.textContent).toContain('Version 2 is still used');
  expect(within(await card('D')).getByText('No file yet')).toBeDefined();
  expect(within(await card('E')).getByText('Being made')).toBeDefined();
});

it.each([
  ['moving', 2],
  ['ready', 1],
] as const)('asks again only while something moves: %s', async (state, times) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  open(TAB, { answers: only({ ...ACCOUNTS, state }) });
  await card('Card accounts');
  await vi.advanceTimersByTimeAsync(3000);
  const asked = vi.mocked(fetch).mock.calls.filter(([path]) => path === `${API}/datasets`);
  expect(asked).toHaveLength(times);
});

it('lets a viewer see everything and change nothing', async () => {
  open(TAB, { role: 'viewer' });
  await card('Card accounts');
  for (const name of ['New table', 'New gold table', 'Prepare a training set']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
});

it('explains the levels when there is nothing yet', async () => {
  open(TAB, { answers: only() });
  expect(await screen.findByText('No data yet')).toBeDefined();
  expect(screen.getByText(/Bronze is each file as it arrived/)).toBeDefined();
  expect(screen.getByRole('button', { name: 'New table' })).toBeDefined();
});

const LOOKED = { columns: RULES.columns, key: RULES.key, day: 'day', outcome: null };
const FILE = new File(['x'], 'card_accounts-2026-08.csv');

async function toLastStep() {
  await userEvent.click(await screen.findByRole('button', { name: 'New table' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.upload(within(dialog).getByLabelText(/choose it/), FILE);
  return dialog;
}

it('makes a table from its first file, and uploads that same file', async () => {
  const sent = open(TAB, {
    answers: {
      [`POST ${API}/datasets/look`]: { body: LOOKED },
      [`POST ${API}/datasets`]: { status: 201, body: ACCOUNTS_DETAIL },
      [`POST ${API}/datasets/card-accounts/versions`]: { status: 201, body: ACCOUNTS_DETAIL },
    },
  });
  const dialog = await toLastStep();
  const name = await within(dialog).findByLabelText('Name of the table');
  expect((name as HTMLInputElement).value).toBe('Card accounts');
  expect((within(dialog).getByLabelText('Who the customer is') as HTMLSelectElement).value).toBe(
    'account_id'
  );
  expect(within(dialog).getByText(/stay in bronze\. They never go to silver/)).toBeDefined();
  await userEvent.selectOptions(within(dialog).getByLabelText('What late_payments is'), 'text');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }));

  await userEvent.click(within(dialog).getByLabelText(/Only what is new/));
  const known = within(dialog).getByLabelText('Known after');
  await userEvent.clear(known);
  await userEvent.type(known, '5');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create and upload' }));

  await waitFor(() => expect(window.location.pathname).toBe(`/p/${PROJECT}/data/card-accounts`));
  expect(sent.map(({ path }) => path.replace(API, ''))).toEqual([
    '/datasets/look',
    '/datasets',
    '/datasets/card-accounts/versions',
  ]);
  expect(sent[1].body).toMatchObject({
    name: 'Card accounts',
    rules: { adds: true, known_after: 5, key: ['account_id', 'day'], most_bad: 5 },
  });
  const { rules } = sent[1].body as { rules: typeof RULES };
  expect(rules.columns.find((column) => column.name === 'late_payments')?.kind).toBe('text');
  expect(sent[2].file?.name).toBe(FILE.name);
});

it('says why a file cannot be read, and stays in the first step', async () => {
  const message = 'The file could not be read as CSV.';
  open(TAB, {
    answers: {
      [`POST ${API}/datasets/look`]: {
        status: 422,
        body: { detail: { error: 'unreadable-file', message } },
      },
    },
  });
  const dialog = await toLastStep();
  expect(await within(dialog).findByText(message)).toBeDefined();
  expect(within(dialog).getByText('Choose another file')).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Next' }).hasAttribute('disabled')).toBe(true);
});

it('does not create the table twice when only its file failed', async () => {
  const message = 'The file is larger than 200 MB.';
  const sent = open(TAB, {
    answers: {
      [`POST ${API}/datasets/look`]: { body: LOOKED },
      [`POST ${API}/datasets`]: { status: 201, body: ACCOUNTS_DETAIL },
      [`POST ${API}/datasets/card-accounts/versions`]: {
        status: 413,
        body: { detail: { error: 'too-large', message } },
      },
    },
  });
  const dialog = await toLastStep();
  await userEvent.click(await within(dialog).findByRole('button', { name: 'Next' }));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create and upload' }));
  expect(await within(dialog).findByText(message)).toBeDefined();
  expect(within(dialog).getByRole('link', { name: 'Open Card accounts' })).toBeDefined();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Upload again' }));
  await waitFor(() => expect(sent.filter((one) => /versions$/.test(one.path))).toHaveLength(2));
  expect(sent.filter((one) => one.path === `${API}/datasets`)).toHaveLength(1);
});

it('joins only tables with a customer and a day into gold', async () => {
  const sent = open(TAB, { answers: { [`POST ${API}/shared-tables`]: { body: FEATURES } } });
  await userEvent.click(await screen.findByRole('button', { name: 'New gold table' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.type(await within(dialog).findByLabelText('Name of the table'), 'Card features');
  expect(within(dialog).getByText(/cannot be joined: Branch visits/)).toBeDefined();
  expect(within(dialog).queryByText('Card outcomes')).toBeNull();
  const bases = within(dialog).getByLabelText('Table to begin with');
  expect(within(bases).getAllByRole('option')).toHaveLength(2);

  await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Credit bureau' }));
  const columns = within(dialog).getByRole('group', { name: 'Columns of Credit bureau' });
  await userEvent.click(within(columns).getByRole('checkbox', { name: 'card_use' }));
  fireEvent.change(within(dialog).getByLabelText('Credit bureau, at most this old'), {
    target: { value: '45' },
  });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create table' }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].body).toEqual({
    name: 'Card features',
    description: '',
    base: 'card-accounts',
    columns: [],
    tables: [{ table: 'bureau', columns: ['card_use'], within: 45 }],
    least_found: 50,
  });
});

it('prepares a training set for a model', async () => {
  const sent = open(TAB, { answers: { [`POST ${API}/training-sets`]: { body: FEATURES } } });
  await userEvent.click(await screen.findByRole('button', { name: 'Prepare a training set' }));
  const dialog = await screen.findByRole('dialog');
  expect(await within(dialog).findByText(/It has a training set already/)).toBeDefined();
  fireEvent.change(within(dialog).getByLabelText('Test, the newest rows'), {
    target: { value: '30' },
  });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Prepare' }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].body).toEqual({
    model: 'card-default',
    features: 'card-features',
    outcomes: 'outcomes',
    test_share: 30,
    test_customers: 25,
    validation_share: 15,
    most_without: 2,
  });
});

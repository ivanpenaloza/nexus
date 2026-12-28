import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../access/constants';
import { open } from './open';
import { ACCOUNTS_DETAIL, PROJECT, RULES } from './samples';

const page = (table: string) => `/p/${PROJECT}/data/${table}`;
const API = `/api/projects/${PROJECT}/datasets/card-accounts`;
const title = (name: string) => screen.findByRole('heading', { level: 1, name });

beforeEach(() => {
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

it('shows where a table comes from, its versions by level, and the way back', async () => {
  open(page('card-accounts'));
  await title('Card accounts');
  const back = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
  expect(back.getByRole('link', { name: 'Data' }).getAttribute('href')).toBe(
    `/p/${PROJECT}?tab=data`
  );
  const usedBy = screen.getByRole('group', { name: 'Used by' });
  expect(within(usedBy).getByRole('link', { name: 'Card features' })).toBeDefined();

  const bronze = screen.getByRole('table', { name: 'Versions in bronze' });
  expect(within(bronze).getByText('accounts-august.csv')).toBeDefined();
  const silver = screen.getByRole('table', { name: 'Versions in silver' });
  expect(within(silver).getAllByText('In use')).toHaveLength(1);
  const run = within(silver).getAllByRole('link', { name: 'Made in run 7' })[0];
  expect(run.getAttribute('href')).toBe(`/p/${PROJECT}/pipelines/clean-new-files?run=7`);
  expect(
    within(silver).getAllByText('acme-nexus-local-silver/cards/card-accounts/version=v0002').length
  ).toBeGreaterThan(0);
});

it('shows why rows are in quarantine, and opens them for editors', async () => {
  open(page('card-accounts'), {
    answers: {
      [`GET ${API}/versions/2/records?layer=quarantine`]: {
        body: {
          columns: ['_row', '_reasons', 'account_id', 'card_use'],
          rows: [[17, 'card_use: above 1.5', 'hidden', '9.5']],
          total: 412,
        },
      },
    },
  });
  await title('Card accounts');
  const why = screen.getByRole('list', { name: /^Why the rows of version 2/ });
  expect(
    within(why)
      .getAllByRole('listitem')
      .map((one) => one.textContent)
  ).toEqual(['card_use: above 1.5300 rows', 'the same row twice112 rows']);
  await userEvent.selectOptions(screen.getByLabelText('File'), '1');
  expect(screen.getByText('Every row of this file was good.')).toBeDefined();
  await userEvent.selectOptions(screen.getByLabelText('File'), '2');
  await userEvent.click(screen.getByRole('button', { name: 'See the bad rows' }));
  const rows = await screen.findByRole('table', { name: 'Bad rows' });
  expect(within(rows).getByText('hidden')).toBeDefined();
  expect(within(rows).getByRole('columnheader', { name: 'Why' })).toBeDefined();
});

it('cleans an old file with the new rules only when they changed', async () => {
  const sent = open(page('card-accounts'), {
    answers: {
      [`GET ${API}`]: { body: { ...ACCOUNTS_DETAIL, rules: { ...RULES, adds: true } } },
      [`POST ${API}/versions/1/again`]: { status: 201, body: ACCOUNTS_DETAIL },
    },
  });
  await title('Card accounts');
  expect(screen.queryByRole('button', { name: 'Use the new rules on version 2' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Use the new rules on version 1' }));
  await waitFor(() => expect(sent.map((one) => one.path)).toEqual([`${API}/versions/1/again`]));
});

it('does not clean an old file again when a newer one has everything', async () => {
  open(page('card-accounts'));
  await title('Card accounts');
  expect(screen.queryByRole('button', { name: /^Use the new rules/ })).toBeNull();
});

it('changes the rules, for the files that arrive from now on', async () => {
  const sent = open(page('card-accounts'), { answers: { [`PUT ${API}/rules`]: { body: {} } } });
  await title('Card accounts');
  await userEvent.click(screen.getByRole('button', { name: 'Change the rules' }));
  const dialog = await screen.findByRole('dialog');
  const largest = within(dialog).getByLabelText('Largest value of card_use');
  await userEvent.clear(largest);
  await userEvent.type(largest, '2');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save the rules' }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].body).toEqual({
    ...RULES,
    columns: RULES.columns.map((one) => (one.name === 'card_use' ? { ...one, most: 2 } : one)),
  });
});

it('uploads a file, and says in place why one is refused', async () => {
  const message = 'This file is already here: it is version 2.';
  const sent = open(page('card-accounts'), {
    answers: {
      [`POST ${API}/versions`]: {
        status: 409,
        body: { detail: { error: 'already-here', message } },
      },
    },
  });
  await title('Card accounts');
  await userEvent.click(screen.getByRole('button', { name: 'Upload a file' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.upload(within(dialog).getByLabelText(/choose it/), new File(['x'], 'again.csv'));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
  expect(await within(dialog).findByText(message)).toBeDefined();
  expect(sent[0].file?.name).toBe('again.csv');
});

it('says what stopped a table and which version is still in use', async () => {
  open(page('card-accounts'), {
    answers: {
      [`GET ${API}`]: {
        body: { ...ACCOUNTS_DETAIL, state: 'stopped', problem: 'Column day is not there.' },
      },
    },
  });
  await title('Card accounts');
  expect(screen.getByText(/Column day is not there\. Version 2 is still the one/)).toBeDefined();
});

it('shows the three parts of a training set, their days and the gap', async () => {
  open(page('training-card-default'));
  await title('Training set of Card default');
  const training = screen.getByRole('group', { name: 'Training' });
  expect(training.textContent).toContain('9,000 rows');
  expect(training.textContent).toContain('1,800 customers');
  expect(training.textContent).toContain('8.1% with missed_payment');
  expect(screen.getByRole('group', { name: 'Validation' })).toBeDefined();
  expect(screen.getByRole('group', { name: 'Test' }).textContent).toContain('1 to 31 Aug 2026');
  const days = screen.getByRole('list', { name: 'Days of each part' });
  expect(
    within(days)
      .getAllByRole('listitem')
      .map((one) => one.textContent)
  ).toEqual([
    'Training31 Jan to 2 May 2026',
    'Validation31 Jan to 2 May 2026',
    'Gap3 May to 31 Jul 2026',
    'Test1 to 31 Aug 2026',
  ]);
  expect(screen.getByText(/known only 90 days later/)).toBeDefined();
});

it('tells how a table of gold is made', async () => {
  open(page('card-features'));
  await title('Card features');
  expect(screen.getByText(/score, at most 45 days old/)).toBeDefined();
  const found = screen.getByRole('list', { name: 'Rows with something known in each table' });
  expect(found.textContent).toBe('Credit bureau96%');
});

it('gives a viewer no records and nothing to change', async () => {
  open(page('card-accounts'), { role: 'viewer' });
  await title('Card accounts');
  expect(screen.getByText('412 bad rows of 24,000, version 2')).toBeDefined();
  for (const name of [/^See the/, /^Use the new rules/, 'Upload a file', 'Change the rules']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
});

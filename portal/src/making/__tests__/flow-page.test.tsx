import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../access/constants';
import { open } from '../../data/__tests__/open';
import {
  ACCOUNTS,
  BUREAU,
  FEATURES,
  FEATURES_DETAIL,
  OUTCOMES,
  PROJECT,
  TABLES,
  TRAINING,
  TRAINING_DETAIL,
} from '../../data/__tests__/samples';

import type { Table } from '../../data/types';

const PAGE = `/p/${PROJECT}/data-and-features`;
const API = `/api/projects/${PROJECT}`;
const only = (...tables: Table[]) => ({
  [`GET ${API}/datasets`]: { body: { ...TABLES, tables } },
});
const source = (name: string) => screen.findByRole('group', { name });
const run = () => screen.getByRole('button', { name: /^Run/ });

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

it('shows the sources, the features in use, the store and the three parts', async () => {
  open(PAGE);
  const accounts = await source('Card accounts');
  expect(within(accounts).getByRole('checkbox', { name: 'Use card_use' })).toHaveProperty(
    'checked',
    true
  );
  expect(within(accounts).queryByText('full_name')).toBeNull();
  expect(within(accounts).getByText('Version 2')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Card features' }).textContent).toContain('Version 4');
  const test = screen.getByRole('button', { name: 'Test' });
  expect(test.textContent).toContain('3,500');
  expect(test.textContent).toContain('Closed until you make a version');
  expect(screen.getByRole('link', { name: /Score the customers/ }).getAttribute('href')).toBe(
    `/p/${PROJECT}/models/card-default/production`
  );
  // Nothing changed, so it can already be used.
  expect(run().textContent).toBe('Run again');
  expect(screen.getByRole('button', { name: 'Train a model' })).toBeDefined();
});

it('lights the lines of the pressed card, and says what it is', async () => {
  open(PAGE);
  await userEvent.click(
    within(await source('Card accounts')).getByRole('button', { name: /Card accounts/ })
  );
  const lit = [...document.querySelectorAll('[data-lit=true]')].map((line) =>
    line.getAttribute('data-line')
  );
  expect(lit).toContain('card-accounts>clean');
  expect(lit).toContain('feature:card-accounts/card_use>store');
  expect(lit.some((line) => line?.includes('bureau'))).toBe(false);
  const details = screen.getByRole('region', { name: 'Details' });
  expect(within(details).getByText('One row for each card and month')).toBeDefined();
  expect(within(details).getByRole('link', { name: 'Open the table' }).getAttribute('href')).toBe(
    `/p/${PROJECT}/data/card-accounts`
  );
});

it('changes the features, and prepares the training set after them', async () => {
  const sent = open(PAGE, {
    answers: { [`PUT ${API}/shared-tables/card-features`]: { body: FEATURES_DETAIL } },
  });
  await userEvent.click(
    within(await source('Card accounts')).getByRole('checkbox', { name: 'Use late_payments' })
  );
  expect(screen.getByRole('status').textContent).toBe('Something changed. Run it');
  expect(screen.queryByRole('button', { name: 'Train a model' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: '70 / 30' }));
  await userEvent.click(run());
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].body).toMatchObject({
    base: 'card-accounts',
    columns: ['card_use'],
    least_found: 50,
    then_prepare: {
      model: 'card-default',
      features: 'card-features',
      outcomes: 'outcomes',
      test_share: 25,
      validation_share: 30,
    },
  });
  // It was asked for: it does not say that something changed.
  await waitFor(() => expect(screen.queryByText('Something changed. Run it')).toBeNull());
});

it('says which version is in production before its features change', async () => {
  const live = { ...FEATURES, in_production: [{ model: 'Card default', version: 5 }] };
  open(PAGE, { answers: only(ACCOUNTS, BUREAU, OUTCOMES, live, TRAINING) });
  const late = within(await source('Card accounts')).getByRole('checkbox', {
    name: 'Use late_payments',
  });
  expect(screen.queryByText(/is in production and reads/)).toBeNull();
  await userEvent.click(late);
  expect(
    screen.getByText(/Version 5 of Card default is in production and reads Card features/)
  ).toBeDefined();
});

it('prepares only the training set when the features are the same', async () => {
  const sent = open(PAGE, {
    answers: { [`POST ${API}/training-sets`]: { status: 201, body: TRAINING_DETAIL } },
  });
  await userEvent.click(await screen.findByRole('button', { name: '80 / 20' }));
  await userEvent.click(run());
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({
    path: `${API}/training-sets`,
    body: { validation_share: 20, features: 'card-features' },
  });
});

it('says why it cannot run', async () => {
  open(PAGE);
  await userEvent.click(
    within(await source('Card accounts')).getByRole('checkbox', { name: 'Use Card accounts' })
  );
  expect(screen.getByRole('alert').textContent).toBe('Choose one feature or more.');
  const bureau = within(await source('Credit bureau'));
  await userEvent.click(bureau.getByRole('checkbox', { name: 'Use card_use' }));
  expect(screen.getByRole('alert').textContent).toMatch(/Card accounts: the table begins with it/);
  expect(run().hasAttribute('disabled')).toBe(true);
});

it('shows the reason that the API gives', async () => {
  const message = 'One of those tables has no good version yet.';
  open(PAGE, {
    answers: {
      [`POST ${API}/training-sets`]: {
        status: 409,
        body: { detail: { error: 'no-data', message } },
      },
    },
  });
  await screen.findByRole('button', { name: 'Card features' });
  await userEvent.click(run());
  expect(await screen.findByText(message)).toBeDefined();
});

it('cannot run nor change while something moves', async () => {
  open(PAGE, {
    answers: only(ACCOUNTS, BUREAU, OUTCOMES, { ...FEATURES, state: 'moving' }, TRAINING),
  });
  const accounts = await source('Card accounts');
  expect(run().textContent).toContain('Running');
  expect(run().hasAttribute('disabled')).toBe(true);
  expect(
    within(accounts).getByRole('checkbox', { name: 'Use card_use' }).hasAttribute('disabled')
  ).toBe(true);
});

it('says when the training set has older features', async () => {
  const levels = { gold: { ...FEATURES.levels.gold!, number: 5 } };
  open(PAGE, { answers: only(ACCOUNTS, BUREAU, OUTCOMES, { ...FEATURES, levels }, TRAINING) });
  expect(await screen.findByText('Made with older features')).toBeDefined();
  expect(screen.getByRole('status').textContent).toBe('There are newer features. Run it');
});

it('lets a viewer look and change nothing', async () => {
  open(PAGE, { role: 'viewer' });
  const accounts = await source('Card accounts');
  for (const box of within(accounts).getAllByRole('checkbox')) {
    expect(box.hasAttribute('disabled')).toBe(true);
  }
  expect(screen.queryByRole('button', { name: /^Run/ })).toBeNull();
});

it('says what to do while there is nothing', async () => {
  open(PAGE, { answers: only() });
  expect(await screen.findByText('No data yet')).toBeDefined();
  expect(screen.getByRole('link', { name: 'Open the Data tab' }).getAttribute('href')).toBe(
    `/p/${PROJECT}?tab=data`
  );
  cleanup();
  open(PAGE, { answers: only(ACCOUNTS) });
  expect(await screen.findByText('No table of features yet')).toBeDefined();
  expect(screen.getByRole('button', { name: 'New gold table' })).toBeDefined();
});

it('makes only the features while there is no model', async () => {
  const sent = open(PAGE, {
    answers: {
      ...only(ACCOUNTS, BUREAU, FEATURES),
      [`GET ${API}/models`]: { body: [] },
      [`PUT ${API}/shared-tables/card-features`]: { body: FEATURES_DETAIL },
    },
  });
  expect(await screen.findByText(/There is no model yet/)).toBeDefined();
  await userEvent.click(run());
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].body).toMatchObject({ then_prepare: null });
});

it('says which source stopped and why, and leads to its steps, its log and its code', async () => {
  open(PAGE);
  const bureau = await source('Credit bureau');
  expect(within(bureau).getByText('File 3 stopped')).toBeDefined();
  expect(within(await source('Card accounts')).queryByText(/stopped/)).toBeNull();
  await userEvent.click(within(bureau).getByRole('button', { name: /Credit bureau/ }));
  const details = screen.getByRole('region', { name: 'Details' });
  expect(within(details).getByText('Why it stopped')).toBeDefined();
  expect(within(details).getByText(BUREAU.problem!)).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Card features' }));
  expect(within(details).getByRole('link', { name: /steps, log and code/ })).toHaveProperty(
    'pathname',
    `/p/${PROJECT}/pipelines/make-card-features`
  );
});

it('shows the outcome by its own name, and says that it is the answer', async () => {
  open(PAGE);
  const outcomes = within(await source('Card outcomes'));
  expect(outcomes.getByText('What the model predicts')).toBeDefined();
  await userEvent.click(outcomes.getByRole('button', { name: /missed_payment/ }));
  const details = screen.getByRole('region', { name: 'Details' });
  expect(within(details).getByText(/the answer that the model learns to predict/)).toBeDefined();
});

it('leads to the pipeline while it runs', async () => {
  const moving = { ...FEATURES, state: 'moving' as const };
  open(PAGE, { answers: only(ACCOUNTS, BUREAU, OUTCOMES, moving, TRAINING) });
  const link = await screen.findByRole('link', { name: 'See it run, step by step' });
  expect(link.getAttribute('href')).toBe(`/p/${PROJECT}/pipelines/make-card-features`);
});

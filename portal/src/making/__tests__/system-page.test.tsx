import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../access/constants';
import { open } from '../../data/__tests__/open';
import { PROJECT } from '../../data/__tests__/samples';

import type { System } from '../types';

const PAGE = `/p/${PROJECT}/system`;
const API = `/api/projects/${PROJECT}`;
const MODEL: System['models'][number] = {
  key: 'card-default',
  name: 'Card default',
  trainings: 51,
  running: 1,
  versions: 3,
  training_set: { table: 'training-card-default', number: 4 },
  live: 2,
  last_scoring: null,
  evaluations: 12,
};
const SYSTEM: System = {
  data: { tables: 3, ready: 2, stopped: 1, newest_file: 'bureau-november.csv' },
  features: {
    tables: [{ key: 'card-features', name: 'Card features', version: 4, features: 7 }],
  },
  models: [MODEL],
};
const show = (system: System = SYSTEM, more = {}) =>
  open(PAGE, { answers: { [`GET ${API}/system`]: { body: system }, ...more } });
const part = (name: RegExp) => screen.findByRole('button', { name });
const details = () => within(screen.getByRole('region', { name: 'Details' }));
const litWires = () => document.querySelectorAll('[data-wire][stroke-dasharray="8 6"]').length;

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

it('says what each part is, what there is now, and where to go', async () => {
  show();
  await userEvent.click(await part(/^Clean data/));
  expect(details().getByText('2 of 3 tables ready')).toBeDefined();
  await userEvent.click(await part(/^Extract and clean/));
  expect(details().getByText(/1 table stopped/)).toBeDefined();
  await userEvent.click(await part(/^Train Trees/));
  expect(details().getByText('1 running now')).toBeDefined();
  expect(details().getByRole('link', { name: 'Open the editor' }).getAttribute('href')).toBe(
    `/p/${PROJECT}/models/card-default/editor`
  );
  await userEvent.click(await part(/^Card features/));
  expect(details().getByRole('link', { name: 'Open the table' }).getAttribute('href')).toBe(
    `/p/${PROJECT}/data/card-features`
  );
});

it('shows the logo of each tool, only where it does the work', async () => {
  show();
  const logos = async (name: RegExp) =>
    [...(await part(name)).querySelectorAll('img')].map((logo) => logo.alt);
  expect(await logos(/^Extract and clean/)).toEqual(['Apache Airflow']);
  expect(await logos(/^Card features/)).toEqual(['Apache Airflow']);
  expect(await logos(/^Train Trees/)).toEqual(['Docker', 'XGBoost', 'scikit-learn', 'PyTorch']);
  expect(await logos(/^Model registry/)).toEqual(['MLflow']);
  expect(await logos(/^Model in production/)).toEqual(['Docker']);
  for (const name of [/^Files/, /^Clean data/, /^All features/, /^Test the candidate/]) {
    expect(await logos(name)).toEqual([]);
  }
  await userEvent.click(await part(/^Train Trees/));
  expect(details().getByText('PyTorch')).toBeDefined();
  await userEvent.click(await part(/^Clean data/));
  expect(details().queryByText('Technology')).toBeNull();
});

it('says plainly what is not connected', async () => {
  show();
  for (const name of [/^Data lake/, /^Databases/, /^Other systems/]) {
    await userEvent.click(await part(name));
    expect(details().getByText(/Not connected yet/)).toBeDefined();
    expect(details().queryByRole('link')).toBeNull();
  }
});

it('opens the screen of each of the four parts', async () => {
  show();
  const at = async (name: string) =>
    (await screen.findByRole('link', { name })).getAttribute('href');
  expect(await at('1. Data pipeline')).toBe(`/p/${PROJECT}/data-and-features`);
  expect(await at('3. Training pipeline')).toBe(`/p/${PROJECT}/models/card-default`);
  expect(await at('4. Production pipeline')).toBe(`/p/${PROJECT}/models/card-default/production`);
});

it('follows a process step by step, and leaves it', async () => {
  show();
  await userEvent.click(await part(/^A new day in production/));
  expect(details().getByText('Step 1 of 5')).toBeDefined();
  expect(litWires()).toBe(1);
  expect((await part(/^New customers/)).getAttribute('aria-pressed')).toBe('true');
  for (let i = 1; i < 5; i += 1) await userEvent.click(await part(/^Next/));
  expect(details().getByText(/a person decides to train again/)).toBeDefined();
  expect((await part(/^Next/)).hasAttribute('disabled')).toBe(true);
  await userEvent.click(await part(/^Back/));
  expect(details().getByText('Step 4 of 5')).toBeDefined();
  await userEvent.click(await part(/^Monitor/));
  expect(details().queryByText(/Step/)).toBeNull();
  expect(litWires()).toBe(0);
});

it('plays alone until the last step', async () => {
  show();
  await userEvent.click(await part(/^Make a new model/));
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  act(() => void vi.advanceTimersByTime(2700));
  expect(details().getByText('Step 2 of 10')).toBeDefined();
  act(() => void vi.advanceTimersByTime(60_000));
  expect(details().getByText('Step 10 of 10')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Play' })).toBeDefined();
});

it('is useful also for an empty project', async () => {
  show({
    data: { tables: 0, ready: 0, stopped: 0, newest_file: null },
    features: { tables: [] },
    models: [],
  });
  expect(await part(/^No features yet/)).toBeDefined();
  await userEvent.click(await part(/^Train Trees/));
  expect(details().getByText('This project has no model yet')).toBeDefined();
  expect(details().getByRole('link', { name: 'Register a model' }).getAttribute('href')).toBe(
    `/p/${PROJECT}`
  );
});

it('counts the tables that do not fit', async () => {
  const table = (n: number) => ({ key: `t${n}`, name: `Table ${n}`, version: 1, features: n });
  show({ ...SYSTEM, features: { tables: [1, 2, 3, 4].map(table) } });
  expect(await part(/^2 more tables/)).toBeDefined();
  expect(screen.queryByRole('button', { name: /^Table 3/ })).toBeNull();
});

it('chooses among several models, on the map and in the steps', async () => {
  const other = { ...MODEL, key: 'fraud', name: 'Fraud', running: 0 };
  show({ ...SYSTEM, models: [MODEL, other] });
  await userEvent.selectOptions(await screen.findByLabelText('Model'), 'fraud');
  await waitFor(() =>
    expect(screen.getByRole('link', { name: '3. Training pipeline' }).getAttribute('href')).toBe(
      `/p/${PROJECT}/models/fraud`
    )
  );
});

it('says when the API has a problem', async () => {
  open(PAGE, {
    answers: {
      [`GET ${API}/system`]: { status: 500, body: { detail: { error: 'x', message: 'It fell.' } } },
    },
  });
  expect(await screen.findByText('It fell.')).toBeDefined();
});

const steps = async () => within(await screen.findByRole('navigation', { name: 'The process' }));

it('goes straight to the only model, from the project too', async () => {
  open(`/p/${PROJECT}`);
  const link = await (await steps()).findByRole('link', { name: '4. Production' });
  await waitFor(() =>
    expect(link.getAttribute('href')).toBe(`/p/${PROJECT}/models/card-default/production`)
  );
  expect(link.getAttribute('aria-current')).toBeNull();
  expect(
    (await screen.findByRole('link', { name: 'See the whole system' })).getAttribute('href')
  ).toBe(PAGE);
});

it('asks which model when there are several', async () => {
  const model = (key: string, name: string) => ({
    ...{ key, name, model_type: 'binary', description: '', versions: [] },
    ...{ created_by: 'lucia@nexus.example', created_at: '2026-12-24T15:00:00Z' },
  });
  const models = [model('a', 'Model A'), model('b', 'Model B')];
  open(`/p/${PROJECT}`, { answers: { [`GET ${API}/models`]: { body: models } } });
  await userEvent.click(await (await steps()).findByRole('button', { name: '3. Training' }));
  const choice = await screen.findByRole('group', { name: '3. Training: choose a model' });
  expect(within(choice).getByRole('link', { name: 'Model B' }).getAttribute('href')).toBe(
    `/p/${PROJECT}/models/b`
  );
});

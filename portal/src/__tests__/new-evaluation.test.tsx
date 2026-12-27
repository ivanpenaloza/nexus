import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../access/constants';
import { App } from '../app';

const at = { created_by: 'ana', created_at: '2026-12-23T18:00:00Z' };
const column = (name: string) => ({ name, kind: 'number', distinct: 32, examples: [] });
const BODIES: Record<string, unknown> = {
  'GET /api/accounts/session': { email: 'ana@bank.com' },
  'GET /api/projects/cards': { key: 'cards', name: 'Cards', description: '', role: 'owner', ...at },
  'GET /api/projects/cards/models': [
    {
      key: 'limit',
      name: 'Credit limit',
      model_type: 'regression',
      description: '',
      versions: [{ version: 1, stage: 'development', notes: '', ...at }],
      ...at,
    },
  ],
  'GET /api/catalog': [
    {
      name: 'regression',
      label: 'Regression',
      roles: { prediction: 'predicted amount', target: 'real amount' },
      optional_roles: { region: 'state of the record' },
      kpis: [],
      graphics: [],
    },
  ],
  'POST /api/projects/cards/uploads': {
    id: 7,
    filename: 'september.csv',
    size_bytes: 10,
    rows: 2,
    columns: ['prediction', 'actual', 'state_code'].map(column),
    ...at,
  },
};

beforeEach(() => {
  window.history.pushState({}, '', '/p/cards/evaluations/new');
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email: 'ana@bank.com', token: 'session-token' })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

it('recognises the state code column and sends the days of the records', async () => {
  const sent: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`;
      if (key === 'POST /api/projects/cards/evaluations') sent.push(JSON.parse(String(init?.body)));
      return key in BODIES
        ? Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(BODIES[key]) })
        : Promise.reject(new Error(`unexpected call: ${key}`));
    })
  );
  render(<App />);

  await userEvent.upload(
    await screen.findByLabelText('File of scored records'),
    new File(['x'], 'september.csv')
  );
  const from = await screen.findByLabelText('Records from (optional)');
  const to = screen.getByLabelText('Records to (optional)');
  const run = screen.getByRole('button', { name: 'Run evaluation' });

  fireEvent.change(from, { target: { value: '2026-09-30' } });
  fireEvent.change(to, { target: { value: '2026-09-01' } });
  expect(screen.getByText('This day is before the first day.')).toBeDefined();
  expect(run.hasAttribute('disabled')).toBe(true);

  fireEvent.change(from, { target: { value: '2026-09-01' } });
  fireEvent.change(to, { target: { value: '2026-09-30' } });
  await userEvent.click(run);
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({
    columns: { prediction: 'prediction', target: 'actual', region: 'state_code' },
    data_from: '2026-09-01',
    data_to: '2026-09-30',
  });
});

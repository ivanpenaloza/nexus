import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../access/constants';
import { App } from '../../app';

const evaluation = (id: number, name: string, version: number, status = 'succeeded') => ({
  id,
  name,
  model: 'default',
  model_name: 'Default',
  version,
  status,
  error: null,
  headline: [],
  checks_passed: null,
  created_at: '2026-08-01T10:00:00Z',
});
const EVALUATIONS = [
  evaluation(70, 'July 2026', 2),
  evaluation(71, 'July 2026', 3),
  evaluation(72, 'August 2026', 3, 'running'),
];

function open(role: string) {
  const project = '/api/projects/cards';
  const bodies: Record<string, unknown> = {
    '/api/accounts/session': { email: 'ana@bank.com' },
    '/api/health': { status: 'ok', environment: 'local' },
    [project]: { key: 'cards', name: 'Cards', role, description: '', models: 1, evaluations: 3 },
    [`${project}/evaluations`]: EVALUATIONS,
    [`${project}/comparisons`]: [],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const body = bodies[url];
      const status = body === undefined ? 404 : 200;
      return Promise.resolve({
        status,
        ok: status === 200,
        json: () => Promise.resolve(body ?? { detail: { message: 'Not here.' } }),
      });
    })
  );
  window.history.pushState({}, '', '/p/cards?tab=evaluations');
  render(<App />);
}

beforeEach(() =>
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email: 'ana@bank.com', token: 't' })
  )
);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

it.each(['viewer', 'editor'])('compares evaluations ticked in the project, as %s', async (role) => {
  const user = userEvent.setup();
  open(role);

  await user.click(await screen.findByRole('checkbox', { name: 'Compare July 2026 (v2)' }));
  expect(screen.getByRole('button', { name: 'Tick two or more to compare' })).toHaveProperty(
    'disabled',
    true
  );
  await user.click(screen.getByRole('checkbox', { name: 'Compare July 2026 (v3)' }));
  await user.click(screen.getByRole('button', { name: 'Compare 2' }));

  expect(window.location.pathname + window.location.search).toBe('/p/cards/compare?ids=70,71');
});

it('does not tick an evaluation that has not finished', async () => {
  open('editor');
  expect(await screen.findByRole('checkbox', { name: 'Compare August 2026 (v3)' })).toHaveProperty(
    'disabled',
    true
  );
});

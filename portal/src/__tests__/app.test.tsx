import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../access/constants';
import { App } from '../app';

type Route = { status?: number; body: unknown };

// The Nexus API is the external boundary, so it is stubbed at fetch.
function stubApi(routes: Record<string, Route>) {
  const calls: { key: string; body?: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`;
      calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const route = routes[key];
      if (!route) return Promise.reject(new Error(`unexpected call: ${key}`));
      const status = route.status ?? 200;
      return Promise.resolve({
        status,
        ok: status < 300,
        json: () => Promise.resolve(route.body),
      });
    })
  );
  return calls;
}

const PROJECT = {
  key: 'retail-credit-risk',
  name: 'Retail credit risk',
  description: 'Card and loan models',
  created_by: 'ana',
  created_at: '2026-12-23T18:00:00Z',
  role: 'owner',
  models: 2,
  evaluations: 5,
  is_sample: false,
};

beforeEach(() => {
  window.history.pushState({}, '', '/');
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

it('shows the landing page to someone who is not signed in', () => {
  window.localStorage.clear();
  stubApi({});
  render(<App />);
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDefined();
});

it('lists the projects of the signed-in person', async () => {
  stubApi({
    'GET /api/accounts/session': { body: { email: 'ana@bank.com' } },
    'GET /api/projects': { body: [PROJECT] },
  });
  render(<App />);

  const link = await screen.findByRole('link', { name: 'Retail credit risk' });
  expect(link.getAttribute('href')).toBe('/p/retail-credit-risk');
  const row = link.closest('tr')!;
  expect(within(row).getByText('Owner')).toBeDefined();
  expect(screen.getByText('ana@bank.com')).toBeDefined();
});

it('shows which installation this is and marks sample projects', async () => {
  stubApi({
    'GET /api/accounts/session': { body: { email: 'ana@bank.com' } },
    'GET /api/health': { body: { status: 'ok', environment: 'local' } },
    'GET /api/projects': { body: [PROJECT, { ...PROJECT, key: 'demo', is_sample: true }] },
  });
  render(<App />);

  expect(await screen.findByText('Local')).toBeDefined();
  expect(await screen.findAllByText('Sample data')).toHaveLength(1);
});

it('explains what to do when there are no projects, and creates one', async () => {
  const calls = stubApi({
    'GET /api/accounts/session': { body: { email: 'ana@bank.com' } },
    'GET /api/projects': { body: [] },
    'POST /api/projects': { status: 201, body: { ...PROJECT, models: 0, evaluations: 0 } },
    'GET /api/projects/retail-credit-risk': { body: { ...PROJECT, models: 0, evaluations: 0 } },
    'GET /api/projects/retail-credit-risk/models': { body: [] },
    'GET /api/catalog': { body: [] },
  });
  render(<App />);

  expect(await screen.findByText('No projects yet')).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'New project' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.type(within(dialog).getByLabelText('Name'), 'Retail credit risk');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create project' }));

  expect(await screen.findByText('No models yet')).toBeDefined();
  expect(calls.find((call) => call.key === 'POST /api/projects')?.body).toEqual({
    key: 'retail-credit-risk',
    name: 'Retail credit risk',
    description: '',
  });
});

it('returns to the landing page when the API says the session is over', async () => {
  stubApi({
    'GET /api/accounts/session': { status: 401, body: { detail: { error: 'no-session' } } },
    'GET /api/projects': { status: 401, body: { detail: { error: 'no-session' } } },
  });
  render(<App />);

  expect(await screen.findByRole('button', { name: 'Log in' })).toBeDefined();
  expect(window.localStorage.getItem(ACCESS_SESSION_STORAGE_KEY)).toBeNull();
});

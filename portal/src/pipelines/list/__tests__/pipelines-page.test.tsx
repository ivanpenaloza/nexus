import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { App } from '../../../app';
import {
  answer,
  BRANCHES,
  DAILY,
  DOWN,
  PIPELINES,
  PRODUCTION,
  PROJECT,
} from '../../__tests__/samples';

import type { Pipelines } from '../../types';

type Sent = { method: string; path: string; body: unknown };

function open(address: string, change: Partial<Pipelines> = {}, isViewer = false): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method !== 'GET') sent.push({ method, path, body: JSON.parse(String(init?.body)) });
      let body = path === '/api/pipelines' ? { ...PIPELINES, ...change } : answer(path);
      if (path === '/api/projects' && isViewer) {
        body = [{ key: PROJECT, name: 'Credit card default', role: 'viewer' }];
      }
      return Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(body ?? {}) });
    })
  );
  window.history.pushState({}, '', address);
  render(<App />);
  return sent;
}

const card = (name: string) => screen.findByRole('region', { name });
const names = () => screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent);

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
});

it('puts what failed first, and leads from the failure to its block', async () => {
  open('/pipelines');
  const failed = await card(BRANCHES.name);

  expect(names()[0]).toBe(BRANCHES.name);
  expect(within(failed).getByText('Failed at 07:00 in Extract')).toBeDefined();
  const why = within(failed).getByRole('link', { name: /17.6%/ });
  expect(why.getAttribute('href')).toBe(`/p/${PROJECT}/pipelines/${BRANCHES.key}/runs/22/extract`);
  const start = within(failed).getByRole('link', { name: `Start ${BRANCHES.name}` });
  expect(start.getAttribute('href')).toContain('/control?do=start');
});

it('filters with counts and keeps the choice in the address', async () => {
  open('/pipelines');
  await card(BRANCHES.name);

  await userEvent.click(screen.getByRole('button', { name: 'Running 1' }));
  expect(names()).toEqual([DAILY.name]);
  expect(window.location.search).toBe('?situation=running');

  await userEvent.type(screen.getByRole('searchbox'), 'branch');
  expect(screen.getByText('No pipeline matches')).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(names()).toHaveLength(4);
});

it('moves along the runs with the arrow keys', async () => {
  open('/pipelines');
  const daily = await card(DAILY.name);
  const runs = within(daily).getByRole('group', { name: /Last 14 runs/ });
  const newest = within(runs).getByRole('link', { name: /^Run 30, 24 Dec: running/ });
  expect(newest.getAttribute('href')).toBe(`/p/${PROJECT}/pipelines/${DAILY.key}?run=30`);

  newest.focus();
  await userEvent.keyboard('{ArrowLeft}');
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'Run 29, 23 Dec: finished, 1 min'
  );
  expect(within(daily).getByText('Run 29, 23 Dec: finished, 1 min')).toBeDefined();
});

it('pauses several at once and lets a run that is going end first', async () => {
  const sent = open('/pipelines?view=table');
  await userEvent.click(await screen.findByRole('checkbox', { name: `Choose ${DAILY.name}` }));
  await userEvent.click(screen.getByRole('checkbox', { name: `Choose ${PRODUCTION.name}` }));
  const bar = screen.getByRole('group', { name: 'Chosen pipelines' });
  await userEvent.click(within(bar).getByRole('button', { name: 'Pause' }));

  const dialog = await screen.findByRole('dialog');
  expect(sent).toEqual([]);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));

  const wanted = Object.fromEntries(sent.map((one) => [one.path.split('/')[5], one.body]));
  expect(wanted).toEqual({
    [DAILY.key]: { wanted: 'pausing' },
    [PRODUCTION.key]: { wanted: 'paused' },
  });
});

it('shows a viewer everything and nothing to change', async () => {
  const pipelines = PIPELINES.pipelines.map((p) => ({ ...p, role: 'viewer' as const }));
  open('/pipelines', { pipelines }, true);
  await card(BRANCHES.name);

  expect(screen.queryByRole('link', { name: /^Start/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'New pipeline' })).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(screen.getAllByText('On').length).toBeGreaterThan(0);
});

it('does not pretend to know how a run goes while Airflow is silent', async () => {
  open('/pipelines', { engine: DOWN });
  const daily = await card(DAILY.name);

  expect(within(daily).getByText('Running today, 08:58')).toBeDefined();
  expect(within(daily).getByText('no news since then')).toBeDefined();
  expect(screen.getByRole('link', { name: 'Airflow not answering' })).toBeDefined();
});

it('says why a pipeline that Airflow cannot read does not start', async () => {
  const broken = { ...DAILY, ready: 'error' as const, ready_problem: 'The file is empty.' };
  open('/pipelines', { pipelines: [broken] });
  const daily = await card(DAILY.name);

  expect(within(daily).getByText(/cannot start. The file is empty/)).toBeDefined();
  expect(within(daily).queryByRole('link', { name: /^Start/ })).toBeNull();
});

it('does not offer to start by hand what only a file starts', async () => {
  const clean = {
    ...DAILY,
    key: 'clean-new-files',
    name: 'Clean new files',
    schedule: null,
    schedule_text: 'When a file is uploaded',
    starts_with: 'file' as const,
    next_runs: [],
  };
  open('/pipelines', { pipelines: [DAILY, clean] });
  expect((await screen.findAllByText('When a file is uploaded')).length).toBeGreaterThan(0);
  expect(screen.getByRole('link', { name: `Start ${DAILY.name}` })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Start Clean new files' })).toBeNull();
});

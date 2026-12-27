import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { App } from '../../../app';
import { answer, DOWN, NOW, PROJECT } from '../../__tests__/samples';

import type { PipelineDetail } from '../../types';

const PAGE = `/p/${PROJECT}/pipelines/card-default-daily`;

/** Opens an address with the sample answers. `change` alters the pipeline. */
function open(address: string, change: Partial<PipelineDetail> = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method !== 'GET')
        sent.push({ method, path, body: JSON.parse(String(init?.body ?? 'null')) });
      const found = answer(path);
      const body =
        path === `/api/projects/${PROJECT}/pipelines/card-default-daily`
          ? { ...(found as PipelineDetail), ...change }
          : found;
      const ok = method !== 'GET' || body !== undefined;
      return Promise.resolve({
        status: ok ? 200 : 404,
        ok,
        json: () =>
          Promise.resolve(ok ? (body ?? {}) : { detail: { error: 'x', message: 'Not here.' } }),
      });
    })
  );
  window.history.pushState({}, '', address);
  render(<App />);
  return sent;
}

const panel = () => within(screen.getByRole('region', { name: 'What is chosen' }));
const panelText = async (text: RegExp) => {
  await screen.findByRole('region', { name: 'What is chosen' });
  return panel().findByText(text);
};
const inAddress = (name: string) => new URLSearchParams(window.location.search).get(name);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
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

it('shows every run and block, and only the marks that appear', async () => {
  open(PAGE);
  expect(await screen.findByRole('heading', { name: 'Card default daily' })).toBeDefined();
  const grid = await screen.findByRole('grid');
  expect(within(grid).getAllByRole('columnheader')).toHaveLength(30);
  expect(within(grid).getAllByRole('gridcell')).toHaveLength(180);
  expect(screen.getByText('Finished on another try')).toBeDefined();
  expect(screen.queryByText('Did not run')).toBeNull();
  expect(panel().getByText(/29 runs finished, 28 of them on time/)).toBeDefined();
});

it('keeps the chosen run and block in the address, and the back button returns', async () => {
  open(PAGE);
  await userEvent.click(await screen.findByRole('gridcell', { name: /^Features, 8 Dec, run 14/ }));
  expect(inAddress('run')).toBe('14');
  expect(inAddress('block')).toBe('features');
  expect(panel().getByRole('heading', { name: /Features/ })).toBeDefined();
  expect(panel().getByRole('link', { name: 'Open block' }).getAttribute('href')).toBe(
    `${PAGE}/runs/14/features`
  );

  window.history.back();
  await waitFor(() => expect(panel().getByRole('heading', { name: 'All runs' })).toBeDefined());
});

it('moves over the grid with the arrow keys and takes the focus along', async () => {
  open(`${PAGE}?run=29`);
  (await screen.findByRole('columnheader', { name: /^Run 29/ })).focus();
  await userEvent.keyboard('{ArrowDown}{ArrowRight}');
  expect([inAddress('run'), inAddress('block')]).toEqual(['30', 'extract']);
  expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Extract, 24 Dec, run 30/);
  await userEvent.keyboard('{Escape}');
  expect(window.location.search).toBe('');
});

it('opens the Gantt with the newest run, and leads its actions to the control screen', async () => {
  open(PAGE);
  await userEvent.click(await screen.findByRole('button', { name: 'Gantt' }));
  expect(inAddress('run')).toBe('30');
  expect(screen.getByRole('button', { name: /^Evaluate: Running/ })).toBeDefined();
  const stop = await panel().findByRole('link', { name: 'Stop run' });
  expect(stop.getAttribute('href')).toBe(`${PAGE}/control?run=30&do=stop`);
});

it('lets a viewer see everything and change nothing', async () => {
  open(`${PAGE}?run=30`, { role: 'viewer' });
  expect(await panelText(/4 of 6 blocks finished/)).toBeDefined();
  expect(screen.queryByRole('link', { name: 'Start a run' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Change time' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Stop run' })).toBeNull();
});

it('keeps showing the runs while Airflow is down, without the actions that need it', async () => {
  open(`${PAGE}?run=30`, { engine: DOWN });
  expect(await screen.findByText(/Airflow is not answering\./)).toBeDefined();
  const stop = await screen.findByRole('link', { name: 'Stop run' });
  expect(stop.getAttribute('aria-disabled')).toBe('true');
  expect(stop.getAttribute('href')).toBeNull();
});

it('says when nothing has run yet', async () => {
  open(`/p/${PROJECT}/pipelines/card-default-training`);
  expect(await screen.findByText('No runs yet')).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Graph' }));
  expect(screen.getByRole('button', { name: /^Extract: usually/ })).toBeDefined();
});

it('pauses past days that are running', async () => {
  const sent = open(`${PAGE}?tab=past`);
  const job = within(await screen.findByRole('region', { name: 'Past days, 10 to 16 Nov' }));
  expect(job.getByText(/3 of 7 days finished/)).toBeDefined();
  await userEvent.click(job.getByRole('button', { name: 'Pause' }));
  expect(sent).toEqual([{ method: 'PUT', path: '/api/past-jobs/1', body: { state: 'paused' } }]);
});

it('explains an address with a run that does not exist', async () => {
  open(`${PAGE}?run=99`);
  expect(await screen.findByText('Run 99 could not be read.')).toBeDefined();
  await userEvent.click(panel().getByRole('button', { name: 'All runs' }));
  expect(inAddress('run')).toBeNull();
});

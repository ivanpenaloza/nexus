import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { App } from '../../../app';
import { answer, DAILY, DOWN, ENGINE, PROJECT } from '../../__tests__/samples';

import type { Engine, EngineBlock, EnginePart } from '../../types';

function open(change: Partial<Engine> = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string) => {
      const body = path === '/api/engine' ? { ...ENGINE, ...change } : answer(path);
      return Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(body ?? {}) });
    })
  );
  window.history.pushState({}, '', '/engine');
  render(<App />);
}

const stopped = (name: EnginePart['name'], from: string): EnginePart[] =>
  ENGINE.parts.map((part) =>
    part.name === name
      ? {
          ...part,
          state: 'down',
          last_at: from,
          history: [...part.history, { state: 'down', from }],
        }
      : part
  );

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

it('shows what runs and what waits, and leads to the blocks', async () => {
  open();
  expect(await screen.findByRole('heading', { name: 'Airflow is healthy' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'Evaluate' }).getAttribute('href')).toBe(
    `/p/${PROJECT}/pipelines/${DAILY.key}/runs/30/evaluate`
  );
  expect(screen.getByText(/^Waits for Evaluate/)).toBeDefined();
  expect(screen.getByRole('link', { name: 'Airflow’s own screen' }).getAttribute('href')).toBe(
    ENGINE.screen
  );

  await userEvent.click(screen.getByRole('button', { name: /^Extract/ }));
  expect(screen.getByRole('link', { name: 'Open the block' }).getAttribute('href')).toBe(
    `/p/${PROJECT}/pipelines/${DAILY.key}/runs/30/extract`
  );
});

it('hides the names of blocks in projects of other people', async () => {
  const other: EngineBlock = {
    ...ENGINE.running[0],
    project: null,
    pipeline: null,
    pipeline_name: null,
    run: null,
    block: null,
    title: null,
  };
  open({ running: [other] });
  expect(await screen.findByText('Another project running')).toBeDefined();
  expect(screen.queryByRole('link', { name: 'Evaluate' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /^A block of another project/ }));
  expect(screen.queryByRole('link', { name: 'Open the block' })).toBeNull();
});

it('says how to help when the scheduler has stopped', async () => {
  open({ state: 'degraded', parts: stopped('scheduler', '2026-12-24T15:00:30Z') });
  const help = await screen.findByRole('region', { name: /^Tell the person who runs the server/ });

  expect(await within(help).findByText(/tomorrow at 06:00/)).toBeDefined();
  await userEvent.click(within(help).getByRole('button', { name: /^For the person/ }));
  expect(within(help).getByText('docker compose restart airflow-scheduler')).toBeDefined();
});

it('calls nothing healthy that it cannot see while Airflow is silent', async () => {
  open({ ...DOWN, parts: stopped('api', '2026-12-24T14:58:00Z') });
  expect(await screen.findByRole('heading', { name: 'Airflow is not answering' })).toBeDefined();
  // The scheduler, the file reader and the key of the colours.
  expect(screen.getAllByText('Not known')).toHaveLength(3);
  expect(screen.getByText('No answer')).toBeDefined();
  expect(screen.queryByRole('link', { name: 'Airflow’s own screen' })).toBeNull();
});

it('shows changes that Airflow does not have yet, and files it cannot read', async () => {
  const [first, second, ...rest] = ENGINE.pipelines;
  open({
    pipelines: [
      { ...first, wanted: 'paused', in_engine: 'on' },
      { ...second, problem: 'SyntaxError on line 5' },
      ...rest,
    ],
  });
  expect(
    await screen.findByRole('heading', { name: 'Airflow is healthy, but cannot read 1 file' })
  ).toBeDefined();
  expect(screen.getByText('SyntaxError on line 5')).toBeDefined();
  expect(screen.getByText('Change not sent yet')).toBeDefined();
  expect(screen.getByText('Cannot start')).toBeDefined();
});

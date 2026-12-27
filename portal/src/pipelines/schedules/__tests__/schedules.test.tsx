import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { App } from '../../../app';
import { answer, DAILY, PIPELINES, PRODUCTION, SCHEDULE } from '../../__tests__/samples';

import type { Pipelines, Schedule, ScheduleItem } from '../../types';

const TOGETHER = '/p/sample-credit-card-default/pipelines';

/** The API of the samples, with some answers changed. Returns what was sent to it. */
function stubApi(changed: { pipelines?: Pipelines; schedule?: Schedule } = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method !== 'GET')
        sent.push({ method, path: url, body: JSON.parse(String(init?.body)) as unknown });
      let body = answer(url) ?? {};
      if (url === '/api/pipelines') body = changed.pipelines ?? body;
      if (url.startsWith('/api/schedule?')) body = changed.schedule ?? body;
      return Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(body) });
    })
  );
  return sent;
}

const changeItems = (change: (item: ScheduleItem) => ScheduleItem): Schedule => ({
  ...SCHEDULE,
  items: SCHEDULE.items.map(change),
});

beforeEach(() => {
  window.history.pushState({}, '', '/schedules');
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email: 'lucia@nexus.example', token: 'token' })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

it('shows how the runs of today went, each one a link to it', async () => {
  stubApi();
  render(<App />);
  const day = await screen.findByRole('group', { name: 'Runs of the day' });

  const failed = await within(day).findByRole('link', {
    name: 'Branch applications daily: Failed 07:00',
  });
  expect(failed.getAttribute('href')).toBe(`${TOGETHER}/branch-applications?run=22`);
  expect(within(day).getByText('in Extract, after 8 s')).toBeDefined();
  expect(within(day).getByText('Paused by marta@nexus.example since 12 Dec')).toBeDefined();
  expect(await screen.findByText('No two runs meet in the next 31 days')).toBeDefined();
});

it('opens a day of the calendar and keeps it in the address', async () => {
  stubApi();
  render(<App />);
  await userEvent.click(
    await screen.findByRole('button', { name: /^Saturday 26 December 2026: 3 runs, 3 planned/ })
  );

  expect(window.location.search).toBe('?day=2026-12-26');
  const day = screen.getByRole('group', { name: 'Runs of the day' });
  expect(within(day).getAllByText('Planned')).toHaveLength(3);
  await userEvent.keyboard('{ArrowRight}{Enter}');
  expect(window.location.search).toBe('?day=2026-12-27');
});

const missedOn22 = changeItems((item) =>
  item.at.startsWith('2026-12-22') && item.pipeline === DAILY.key
    ? { ...item, state: 'missed', started_at: null, finished_at: null }
    : item
);

it('offers to run a missed day, until another run has done it', async () => {
  stubApi({ schedule: missedOn22 });
  render(<App />);
  const run = await screen.findByRole('link', { name: `Run the missed days of ${DAILY.name}` });
  expect(run.textContent).toBe('Run 22 Dec');
  expect(run.getAttribute('href')).toBe(
    `${TOGETHER}/${DAILY.key}/control?do=past&first=2026-12-22&last=2026-12-22`
  );
  cleanup();

  const again = { ...DAILY.recent[0], number: 31, as_of: '2026-12-22' };
  stubApi({
    schedule: missedOn22,
    pipelines: {
      ...PIPELINES,
      pipelines: [{ ...DAILY, recent: [...DAILY.recent, again] }, PRODUCTION],
    },
  });
  render(<App />);
  expect(await screen.findByText(/Nothing was missed in the last 30 days/)).toBeDefined();
  expect(screen.queryByRole('region', { name: 'Missed runs' })).toBeNull();
});

it('warns when the runs of two pipelines would go on together', async () => {
  stubApi({
    schedule: changeItems((item) =>
      item.state === 'planned' && item.pipeline === PRODUCTION.key
        ? { ...item, at: item.at.replace('T12', 'T15') }
        : item
    ),
  });
  render(<App />);
  expect(
    await screen.findByText(
      'Card default daily and Card default, production version run at the same time on 7 of the next 31 days'
    )
  ).toBeDefined();
});

it('pauses past days, and asks before it stops them', async () => {
  const sent = stubApi();
  render(<App />);
  await userEvent.click(
    await screen.findByRole('button', { name: `Pause the past days of ${DAILY.name}` })
  );
  await waitFor(() =>
    expect(sent).toEqual([{ method: 'PUT', path: '/api/past-jobs/1', body: { state: 'paused' } }])
  );
  await userEvent.click(
    await screen.findByRole('button', { name: `Stop the past days of ${DAILY.name}` })
  );
  expect(sent).toHaveLength(1);
  const question = await screen.findByRole('dialog');
  await userEvent.click(within(question).getByRole('button', { name: 'Stop' }));
  await waitFor(() => expect(sent[1].body).toEqual({ state: 'stopped' }));
});

it('lets a viewer read and change nothing', async () => {
  stubApi({
    schedule: missedOn22,
    pipelines: {
      ...PIPELINES,
      pipelines: PIPELINES.pipelines.map((pipeline) => ({ ...pipeline, role: 'viewer' })),
    },
  });
  render(<App />);
  expect(await screen.findByText('1 run was missed')).toBeDefined();
  expect(screen.getAllByText('See its runs')).toHaveLength(4);
  for (const name of [/^Change time/, /^Run past days/, /^Pause the past/, /^Stop the past/])
    expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByRole('link', { name: /^(Start|Run the missed)/ })).toBeNull();
});

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { App } from '../../../app';

import type { Places, PlacesEvaluation } from '../../../api/types';

const PROJECT = {
  key: 'cards',
  name: 'Cards',
  description: '',
  created_by: 'ana',
  created_at: '2026-12-23T18:00:00Z',
  role: 'owner',
  models: 1,
  evaluations: 3,
  is_sample: true,
};
const version = (number: number, stage: string) => ({
  version: number,
  stage,
  notes: '',
  created_by: 'ana',
  created_at: '2026-12-23T18:00:00Z',
});
const MODEL = {
  key: 'default-90',
  name: 'Card default 90 days',
  model_type: 'binary',
  description: '',
  created_by: 'ana',
  created_at: '2026-12-23T18:00:00Z',
  versions: [version(3, 'production'), version(4, 'candidate')],
};

const TOOL = {
  id: 1,
  kind: 'country_map',
  name: 'Country map',
  settings: { state: null, areas: [] },
  created_by: 'ana',
  created_at: '2026-12-23T18:00:00Z',
};

/** KS by state code; null is a state with too few events. */
function evaluation(
  id: number,
  number: number,
  month: string,
  states: Record<string, number | null>
): PlacesEvaluation {
  return {
    id,
    name: `Evaluation ${id}`,
    version: number,
    data_from: `2026-${month}-01`,
    data_to: `2026-${month}-30`,
    rows: 24000,
    events: 1920,
    average_score: 0.081,
    kpis: { ks: 0.41 },
    has_positions: true,
    checks: [{ kpi: 'ks', operator: '>=', threshold: 0.337, value: 0.41, passed: true }],
    regions: Object.entries(states).map(([code, ks]) => ({
      code,
      rows: 812,
      events: ks === null ? 12 : 70,
      few: ks === null,
      average_score: 0.09,
      kpis: { ks },
    })),
  };
}

const PLACES: Places = {
  kpis: [
    {
      name: 'ks',
      label: 'KS',
      unit: 'ratio',
      higher_is_better: true,
      description: 'How well the score ranks.',
    },
  ],
  evaluations: [
    evaluation(1, 4, '06', { '27': 0.36, '14': 0.45, '04': null }),
    evaluation(2, 3, '09', { '27': 0.335, '14': 0.42, '04': null }),
    evaluation(3, 4, '09', { '27': 0.308, '14': 0.44, '04': null }),
  ],
};

function open(places: Places, address = '/p/cards?tab=map') {
  const bodies: Record<string, unknown> = {
    '/api/accounts/session': { email: 'ana@bank.com' },
    '/api/health': { status: 'ok', environment: 'local' },
    '/api/projects/cards': PROJECT,
    '/api/projects/cards/tools': [TOOL],
    '/api/projects/cards/models': [MODEL],
    '/api/projects/cards/models/default-90/places': places,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url in bodies
        ? Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(bodies[url]) })
        : Promise.reject(new Error(`unexpected call: ${url}`))
    )
  );
  window.history.pushState({}, '', address);
  render(<App />);
}

const address = () => new URLSearchParams(window.location.search);
const tableRow = (name: string) =>
  within(screen.getByRole('table')).getByRole('button', { name }).closest('tr')!;

beforeEach(() => {
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email: 'ana@bank.com', token: 'session-token' })
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

it('starts at the newest month and version, with the weakest state chosen', async () => {
  open(PLACES);

  expect(
    await screen.findByText(
      'Tabasco is under the limit of 33.7%: 30.8%, against 41.0% in the whole country.'
    )
  ).toBeDefined();
  expect(await screen.findByText('Under the limit')).toBeDefined();
  const chosen = await screen.findByRole('radio', { name: /^Tabasco, 30.8%, under the limit/ });
  expect(chosen.getAttribute('aria-checked')).toBe('true');
  expect(within(tableRow('Campeche')).getByText('Too few')).toBeDefined();
  expect(within(tableRow('Sonora')).getByText('Under 5')).toBeDefined();
  // Worst first, then the state with too few events, then the ones without records.
  const names = within(screen.getByRole('table'))
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent);
  expect(names.slice(0, 2)).toEqual(['TabascoUnder', 'Jalisco']);
});

it('chooses a state from the table and with the arrow keys on the map', async () => {
  open(PLACES);
  const tabasco = await screen.findByRole('radio', { name: /^Tabasco/ });

  await userEvent.click(tableRow('Jalisco'));
  expect(address().get('state')).toBe('14');
  expect(address().get('tab')).toBe('map');
  expect(tabasco.getAttribute('aria-checked')).toBe('false');

  screen.getByRole('radio', { name: /^Jalisco/ }).focus();
  await userEvent.keyboard('{ArrowUp}');
  const next = document.activeElement!;
  expect(next.getAttribute('aria-checked')).toBe('true');
  expect(next.getAttribute('data-state')).toBe(address().get('state'));
  expect(address().get('state')).not.toBe('14');
});

it('compares the newest version with the one in production', async () => {
  open(PLACES);

  expect(await screen.findByRole('button', { name: 'Version 3, in production' })).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Difference' }));
  expect(
    screen.getByText(
      'Version 4 is better than version 3 in 1 of 2 states. The weakest change is in Tabasco: −2.7 points.'
    )
  ).toBeDefined();
  expect(address().get('version')).toBe('difference');
});

it('restores what the address says and plays to the last month, then stops', async () => {
  open(PLACES, '/p/cards?tab=map&month=2026-06&state=14');
  expect(await screen.findByRole('radio', { name: /^Jalisco, 45.0%/ })).toBeDefined();

  await userEvent.click(screen.getByRole('button', { name: 'Play every month' }));
  expect(screen.getByRole('button', { name: 'Pause' })).toBeDefined();
  await waitFor(() => expect(address().get('month')).toBe('2026-09'), { timeout: 3000 });
  expect(await screen.findByRole('button', { name: 'Play every month' })).toBeDefined();
  expect(screen.getByRole('radio', { name: /^Jalisco, 44.0%/ })).toBeDefined();
});

it('explains what to do when no evaluation has places', async () => {
  open({ kpis: [], evaluations: [] });
  expect(await screen.findByText('No places to show yet')).toBeDefined();
});

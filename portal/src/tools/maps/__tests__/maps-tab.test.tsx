import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { App } from '../../../app';
import { FakeMap } from './fake-map';

import type { PlaceNumbers, Role, Tool } from '../../../api/types';

vi.mock('maplibre-gl', async () => {
  const { FakeMap: Map } = await import('./fake-map');
  const Control = vi.fn();
  return {
    default: { Map, NavigationControl: Control, AttributionControl: Control, addProtocol: vi.fn() },
  };
});
vi.mock('pmtiles', () => ({
  PMTiles: class {
    getHeader = () => Promise.resolve({});
  },
  Protocol: class {
    tile = vi.fn();
    add = vi.fn();
  },
}));

const AT = '2026-12-23T18:00:00Z';
const square = (west: number, south: number, size: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [west + size, south],
      [west + size, south + size],
      [west, south + size],
      [west, south],
    ],
  ],
});
const border = (code: string, geometry: GeoJSON.Polygon, name?: string) => ({
  type: 'Feature',
  id: Number(code),
  properties: { code, name },
  geometry,
});
const numbers = (rows: number, ks: number | null): PlaceNumbers => ({
  rows,
  events: Math.round(rows / 10),
  few: ks === null,
  average_score: 0.1,
  average_outcome: 0.12,
  kpis: { ks },
});
const TABASCO = border('27', square(-94, 17, 2));
const JALISCO = border('14', square(-105, 19, 3));
const EVALUATION = {
  id: 7,
  name: 'September',
  version: 1,
  data_from: '2026-09-01',
  data_to: '2026-09-30',
  checks: [{ kpi: 'ks', operator: '>=', threshold: 0.35, value: 0.41, passed: true }],
  has_positions: true,
  regions: [
    { code: '14', ...numbers(900, 0.45) },
    { code: '27', ...numbers(500, 0.31) },
  ],
  ...numbers(1400, 0.41),
};
const KPI = {
  name: 'ks',
  label: 'KS',
  unit: 'ratio',
  higher_is_better: true,
  description: 'How well the score ranks.',
};
const tool = (
  id: number,
  kind: Tool['kind'],
  name: string,
  areas: Tool['settings']['areas'] = []
) => ({
  id,
  kind,
  name,
  settings: { areas },
  created_by: 'ana',
  created_at: AT,
});

type Call = { method: string; path: string; query: URLSearchParams; body?: unknown };
let calls: Call[];
let tools: Tool[];
let evaluations: object[];

/** A small Nexus with one project; the maps are kept, so that changes can be seen. */
function answer({ method, path, body }: Call): unknown {
  const evaluation = '/projects/cards/evaluations/7';
  if (path.startsWith('/projects/cards/tools')) {
    const id = Number(path.split('/')[4]);
    if (path.endsWith('/areas')) {
      const { areas } = tools.find((t) => t.id === id)!.settings;
      return areas.map((a) => ({ id: a.id, numbers: numbers(700, 0.4) }));
    }
    if (method === 'POST') {
      // cast: the dialog sends a whole new map
      tools = [...tools, { ...tool(9, 'country_map', ''), ...(body as object) }];
      return tools[tools.length - 1];
    }
    if (method === 'PATCH') {
      tools = tools.map((t) => (t.id === id ? { ...t, ...(body as object) } : t));
      return tools.find((t) => t.id === id);
    }
    if (method === 'DELETE') tools = tools.filter((t) => t.id !== id);
    return tools;
  }
  const answers: Record<string, unknown> = {
    '/accounts/session': { email: 'ana@bank.com' },
    '/health': { status: 'ok', environment: 'local' },
    '/projects/cards/models': [
      {
        key: 'pd',
        name: 'Card default',
        model_type: 'binary',
        description: '',
        created_by: 'ana',
        created_at: AT,
        versions: [
          { version: 1, stage: 'production', notes: '', created_by: 'ana', created_at: AT },
        ],
      },
    ],
    '/projects/cards/models/pd/places': { kpis: [KPI], evaluations },
    '/borders/states': { type: 'FeatureCollection', features: [JALISCO, TABASCO] },
    '/borders/names': { '27004': 'Centro', '27005': 'Comalcalco', '14039': 'Guadalajara' },
    '/borders/states/27': {
      type: 'FeatureCollection',
      features: [border('27004', square(-93.5, 17.5, 0.8), 'Centro')],
      outline: TABASCO,
    },
    [`${evaluation}/municipalities`]: [{ code: '27004', ...numbers(320, 0.29) }],
    [`${evaluation}/hexagons`]: {
      metres: 1000,
      hexagons: [
        // Fuller, and inside the rectangle around Tabasco, but in Chiapas.
        {
          lng: -92.6,
          lat: 17.2,
          municipality: '07059',
          rows: 90,
          average_score: 0.1,
          average_outcome: 0.1,
        },
        {
          lng: -93.1,
          lat: 17.9,
          municipality: '27004',
          rows: 42,
          average_score: 0.1,
          average_outcome: 0.2,
        },
      ],
    },
    [`${evaluation}/records`]: {
      total: 1,
      records: [
        {
          lng: -93.1,
          lat: 17.9,
          id: 'C0042',
          prediction: 0.081,
          outcome: 1,
          details: { card: 'Gold' },
        },
      ],
    },
    [`${evaluation}/area`]: numbers(260, null),
  };
  if (!(path in answers)) throw new Error(`unexpected call: ${method} ${path}`);
  return answers[path];
}

function open(map: number | undefined, role: Role = 'editor', more = '') {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const { pathname, searchParams } = new URL(url, 'http://nexus');
      const call = {
        method: init?.method ?? 'GET',
        path: pathname.replace('/api', ''),
        query: searchParams,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      const project = {
        key: 'cards',
        name: 'Cards',
        description: '',
        created_by: 'ana',
        created_at: AT,
        role,
        models: 1,
        evaluations: 1,
        is_sample: false,
      };
      const content = call.path === '/projects/cards' ? project : answer(call);
      return Promise.resolve({
        status: call.method === 'DELETE' ? 204 : 200,
        ok: true,
        json: () => Promise.resolve(content),
      });
    })
  );
  window.history.pushState({}, '', `/p/cards?tab=map${map ? `&map=${map}` : ''}${more}`);
  render(<App />);
}

const asked = (path: string) => calls.filter((c) => c.path.endsWith(path));
const drawn = (source: string) => FakeMap.last.sources.get(source)?.features ?? [];
const properties = (source: string, code: string) =>
  drawn(source).find((f) => f.properties?.code === code)?.properties;
const place = () => screen.getByRole('region', { name: 'Chosen place' });

beforeEach(() => {
  calls = [];
  evaluations = [EVALUATION];
  tools = [
    tool(1, 'country_map', 'Country map'),
    tool(2, 'street_map', 'Streets'),
    tool(3, 'area_map', 'Regions', [{ id: 'gulf', name: 'Gulf', states: ['27'] }]),
    tool(4, 'column_map', 'Columns'),
  ] as Tool[];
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

// --- Adding, changing and removing --------------------------------------------------------

it('adds a map chosen by its picture and opens it', async () => {
  open(undefined);
  await userEvent.click(await screen.findByRole('button', { name: 'Add a map' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getAllByRole('radio')).toHaveLength(4);

  await userEvent.click(within(dialog).getByRole('radio', { name: '3D columns' }));
  const name = within(dialog).getByLabelText('Name');
  expect(name).toHaveProperty('value', '3D columns'); // follows the kind until it is changed
  await userEvent.clear(name);
  await userEvent.type(name, 'Losses in 3D');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add map' }));

  // Its button appears first, and the map opens a moment later.
  await screen.findByRole('button', { name: 'Losses in 3D', current: 'page' });
  expect(asked('/tools').find((c) => c.method === 'POST')?.body).toEqual({
    kind: 'column_map',
    name: 'Losses in 3D',
    settings: { areas: [] },
  });
  expect(await screen.findByRole('region', { name: /3D columns/ })).toBeDefined();
});

it('changes the kind of a map without losing its areas', async () => {
  open(3);
  await userEvent.click(await screen.findByRole('button', { name: 'Change this map' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Country to street' }));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(tools.find((t) => t.id === 3)?.kind).toBe('street_map'));
  expect(tools.find((t) => t.id === 3)?.settings.areas).toHaveLength(1);
  expect(await screen.findByRole('region', { name: 'Regions: map with streets' })).toBeDefined();
});

it('asks before removing a map', async () => {
  open(3);
  await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
  expect(
    await screen.findByText(/The map and the areas saved in it go away for everyone/)
  ).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Remove map' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('button', { name: 'Regions' })).toBeNull();
  expect(tools.map((t) => t.id)).toEqual([1, 2, 4]);
});

it('keeps the choices when people open another map', async () => {
  open(1);
  await userEvent.click(await screen.findByRole('radio', { name: /^Jalisco/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Streets' }));
  expect(await screen.findByRole('region', { name: 'Streets: map with streets' })).toBeDefined();
  const address = new URLSearchParams(window.location.search);
  expect([address.get('map'), address.get('state')]).toEqual(['2', '14']);
});

it('gives a viewer the maps without the buttons that change them', async () => {
  open(3, 'viewer');
  expect(await screen.findByRole('button', { name: 'Streets' })).toBeDefined();
  expect(await within(await screen.findByRole('table')).findByText('700')).toBeDefined();
  for (const name of ['Add a map', 'Change this map', 'Remove', 'Corners']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
});

// --- Country to street ---------------------------------------------------------------------

it('goes from the country to a state, its municipality and one record', async () => {
  open(2);
  await screen.findByRole('region', { name: 'Chosen place' });
  await waitFor(() => expect(drawn('states')).toHaveLength(2));
  expect(within(place()).getByText('Mexico')).toBeDefined();
  expect(properties('states', '27')?.color).not.toBe(properties('states', '14')?.color);

  act(() =>
    FakeMap.last.click([-93, 18], [{ layer: { id: 'states-fill' }, properties: { code: '27' } }])
  );
  expect(await within(place()).findByText('Tabasco')).toBeDefined();
  expect(within(place()).getByText('Under the limit')).toBeDefined();
  await waitFor(() => expect(properties('towns', '27004')?.opacity).toBeGreaterThan(0));

  act(() =>
    FakeMap.last.click([-93, 18], [{ layer: { id: 'towns-fill' }, properties: { code: '27004' } }])
  );
  expect(await within(place()).findByText('Centro')).toBeDefined();
  expect(within(place()).getByText('29.0%')).toBeDefined();

  expect(asked('/records')).toHaveLength(0); // single records only when people are that close
  await userEvent.click(screen.getByRole('button', { name: 'Streets', pressed: false }));
  await waitFor(() => expect(drawn('records')).toHaveLength(1));
  act(() =>
    FakeMap.last.click([-93.1, 17.9], [{ layer: { id: 'records-dot' }, properties: { index: 0 } }])
  );
  expect(await within(place()).findByText('C0042')).toBeDefined();
  expect(within(place()).getByText('Gold')).toBeDefined();
});

it('never asks for single records as a viewer', async () => {
  open(2, 'viewer');
  await screen.findByRole('region', { name: 'Chosen place' });
  await waitFor(() => expect(drawn('states')).toHaveLength(2));
  await userEvent.click(screen.getByRole('button', { name: 'Streets', pressed: false }));
  expect(await screen.findByText('Single records are only for editors and owners.')).toBeDefined();
  await waitFor(() => expect(drawn('hexagons')).toHaveLength(2));
  expect(FakeMap.last.centre).toEqual({ lng: -93.1, lat: 17.9 });
  expect(asked('/records')).toHaveLength(0);
});

it('finds a place without accents and says when there is none', async () => {
  open(2);
  const search = await screen.findByRole('combobox', { name: 'Find a state or municipality' });
  await waitFor(() => expect(drawn('states')).toHaveLength(2));
  await userEvent.type(search, 'atlantis');
  expect(screen.getByText('No state or municipality has that name.')).toBeDefined();
  await userEvent.clear(search);
  await userEvent.type(search, 'cén');
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['CentroTabasco']);
  await userEvent.keyboard('{Enter}');
  expect(await within(place()).findByRole('heading', { name: 'Centro' })).toBeDefined();
});

// --- Areas ---------------------------------------------------------------------------------

it('draws an area with corners, changes it by dragging and saves it', async () => {
  open(3);
  await userEvent.click(await screen.findByRole('button', { name: 'Corners' }));
  await waitFor(() => expect(drawn('areas')).toHaveLength(1));
  act(() => {
    FakeMap.last.click([-100, 20]);
    FakeMap.last.click([-99, 20]);
    FakeMap.last.click([-99, 21]);
    FakeMap.last.click([-100, 20]); // back on the first corner
  });
  const table = await screen.findByRole('table');
  expect(await within(table).findByText('260')).toBeDefined();
  expect(within(table).getByText('Too few')).toBeDefined();

  await waitFor(() => expect(drawn('handles')).toHaveLength(3));
  act(() =>
    FakeMap.last.drag(
      [-99, 21],
      [-98, 22],
      [{ layer: { id: 'handles-dot' }, properties: { index: 2 } }]
    )
  );
  const name = screen.getByLabelText('Name of the area');
  await userEvent.clear(name);
  await userEvent.type(name, 'Old centre');
  await userEvent.click(screen.getByRole('button', { name: 'Save area' }));

  await waitFor(() => expect(tools.find((t) => t.id === 3)?.settings.areas).toHaveLength(2));
  expect(tools.find((t) => t.id === 3)?.settings.areas[1]).toMatchObject({
    name: 'Old centre',
    polygon: [
      [-100, 20],
      [-99, 20],
      [-98, 22],
    ],
  });
});

it('joins states into an area and takes one out again', async () => {
  open(3);
  await userEvent.click(await screen.findByRole('button', { name: 'States' }));
  await waitFor(() => expect(drawn('states')).toHaveLength(2));
  const state = (code: string) => [{ layer: { id: 'states-fill' }, properties: { code } }];
  act(() => FakeMap.last.click([-93, 18], state('27')));
  act(() => FakeMap.last.click([-104, 20], state('14')));
  await waitFor(() =>
    expect(asked('/area').map((c) => c.body)).toContainEqual({ states: ['14', '27'] })
  );
  act(() => FakeMap.last.click([-93, 18], state('27')));
  await waitFor(() => expect(drawn('areas')).toHaveLength(2)); // Gulf, and the new one with Jalisco
});

// --- Columns -------------------------------------------------------------------------------

it('raises the states by how much more happened than was predicted', async () => {
  EVALUATION.regions[1].average_outcome = 0.2;
  open(4);
  const ranking = await screen.findByRole('region', { name: 'Highest columns' });
  expect((await within(ranking).findAllByRole('listitem')).map((li) => li.textContent)).toEqual([
    'Tabasco500 records+10.0 points',
    'Jalisco900 records+2.0 points',
  ]);
  const height = (index: number) => Number(drawn('columns')[index].properties?.height);
  expect(height(1)).toBeGreaterThan(height(0) * 3);

  await userEvent.click(screen.getByRole('button', { name: 'Records' }));
  expect(within(ranking).getAllByRole('listitem')[0].textContent).toContain('Jalisco');
  await waitFor(() => expect(height(0)).toBeGreaterThan(height(1)));
});

// --- A month in which the version has no evaluation -----------------------------------------

it.each([
  [2, 'Streets', '&state=27'],
  [3, 'Regions', ''],
  [4, 'Columns', ''],
])('says so in map %i, and never shows the numbers of another month', async (map, _name, more) => {
  // Version 2 was only evaluated in August; the map moves there while it shows version 1.
  const august = { data_from: '2026-08-01', data_to: '2026-08-31' };
  evaluations = [{ ...EVALUATION, id: 8, version: 2, ...august }, EVALUATION];
  open(map, 'viewer', `&version=1${more}`);
  const month = await screen.findByRole('slider', { name: /month/i });
  if (map === 3) await screen.findByText('700');
  fireEvent.change(month, { target: { value: '0' } });
  expect(window.location.search).toContain('month=2026-08');
  expect((await screen.findAllByText(/no evaluation in this month/i)).length).toBeGreaterThan(0);
  expect(screen.queryByText('700')).toBeNull();
  expect(screen.queryByText(/Counting|no coordinates|Fewer than 5 records here/)).toBeNull();
});

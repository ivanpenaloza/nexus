import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../access/constants';
import { App } from '../../app';

// Plotly needs a real browser to draw; what it is asked to draw is what matters here.
const plotly = vi.hoisted(() => ({ react: vi.fn(), purge: vi.fn() }));
vi.mock('plotly.js-dist-min', () => ({ default: plotly }));

const kpi = (name: string, label: string, value: number, higher_is_better = true) => ({
  name,
  label,
  value,
  unit: 'ratio',
  higher_is_better,
  description: '',
});

function evaluation(id: number, version: number, filename: string, auc: number, error: number) {
  return {
    id,
    name: 'July 2026',
    model: 'default',
    model_name: 'Default',
    status: 'succeeded',
    version,
    filename,
    data_from: null,
    data_to: null,
    report: {
      rows: 24000,
      checks: [],
      segments: [],
      kpis: [
        kpi('auc', 'AUC', auc),
        kpi('calibration_error', 'Calibration error', error, false),
        kpi('event_rate', 'Event rate', auc / 10),
        kpi('recall', 'Recall', 0.44),
      ],
      charts: [
        {
          type: 'line',
          graphic: 'roc',
          title: 'ROC curve',
          description: '',
          x_axis: 'False positive rate',
          y_axis: 'True positive rate',
          series: [
            { name: 'Model', x: [0, 1], y: [0, auc] },
            { name: 'Random', x: [0, 1], y: [0, 1] },
          ],
        },
        {
          type: 'bar',
          graphic: 'score_distribution',
          title: 'Score distribution',
          description: '',
          x_axis: 'Score',
          y_axis: 'Share',
          series: [
            { name: 'Non-events', x: [1, 2], y: [0.4, 0.6] },
            { name: 'Events', x: [1, 2], y: [0.2, 0.8] },
          ],
        },
      ],
    },
  };
}

const run = (id: string, version: number | null, depth: number, auc: number) => ({
  id,
  name: `Run ${id}`,
  version,
  started_at: null,
  settings: {
    max_depth: depth,
    eta: 0.1,
    objective: 'binary',
    ...(id === 'b' && { customers: 12000, trained_on: '2026-01-01 to 2026-05-31' }),
  },
  results: { 'july.csv': { auc, recall: 0.4 + depth / 100 } },
});
const HEADS = [
  { name: 'auc', label: 'AUC', unit: 'ratio', higher_is_better: true, description: '' },
  { name: 'recall', label: 'Recall', unit: 'ratio', higher_is_better: true, description: '' },
];
const RUNS = [
  run('a', 2, 3, 0.791),
  run('b', 3, 4, 0.812),
  ...[1, 2, 5, 6, 7, 8, 9].map((depth) => run(`x${depth}`, null, depth, 0.8 - depth / 100)),
];
const MARGINS = {
  same_records: true,
  rounds: 200,
  confidence: 95,
  ranges: { auc: [0.01, 0.03], calibration_error: [-0.002, 0.004], recall: [0, 0] },
};
const HISTORY = {
  kpis: HEADS,
  evaluations: [60, 70, 71].map((id, i) => ({
    id,
    name: 'July 2026',
    version: id === 71 ? 3 : 2,
    data_from: `2026-0${6 + Math.min(i, 1)}-01`,
    data_to: null,
    kpis: { auc: 0.79 + i / 100 },
    checks: [{ kpi: 'auc', operator: '>=', threshold: 0.75, value: 0.79, passed: true }],
  })),
};
const SETTINGS = { evaluations: [70, 71], baseline: 70, hidden: [], charts: ['table'] };

/** Opens the page with an API that keeps what is saved. Returns the bodies that were sent. */
function open(
  evaluations: ReturnType<typeof evaluation>[],
  { query, role = 'editor', extra }: { query?: string; role?: string; extra?: object } = {}
) {
  const project = '/api/projects/cards';
  const model = `${project}/models/default`;
  const bodies: Record<string, unknown> = {
    '/api/accounts/session': { email: 'ana@bank.com' },
    '/api/health': { status: 'ok', environment: 'local' },
    [project]: { key: 'cards', name: 'Cards', role },
    [`${model}/runs`]: { connected: true, kpis: HEADS, runs: RUNS },
    [`${model}/runs/a/curves`]: [{ name: 'val_auc', steps: [0, 1], values: [0.7, 0.8] }],
    [`${model}/runs/b/curves`]: [
      { name: 'train_auc', steps: [0, 1], values: [0.7, 0.9] },
      { name: 'val_auc', steps: [0, 1], values: [0.7, 0.81] },
    ],
    [`${model}/history`]: HISTORY,
    [`${project}/evaluations/71/margins?against=70`]: MARGINS,
    [`${project}/evaluations/72/margins?against=70`]: MARGINS,
    [`${project}/comparisons/5`]: { id: 5, name: 'July race', settings: SETTINGS },
    ...extra,
  };
  for (const e of evaluations) bodies[`${project}/evaluations/${e.id}`] = e;
  const sent: { method: string; url: string; body: { settings: typeof SETTINGS } }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      const answer = (body: unknown, status = 200) =>
        Promise.resolve({ status, ok: status < 400, json: () => Promise.resolve(body) });
      if (init.method === 'POST' || init.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        sent.push({ method: init.method, url, body });
        bodies[`${project}/comparisons/5`] = { id: 5, name: 'July race', ...body };
        return answer(bodies[`${project}/comparisons/5`]);
      }
      if (bodies[url] === 'down') return answer({ detail: { message: 'MLflow is asleep.' } }, 503);
      return url in bodies ? answer(bodies[url]) : Promise.reject(new Error(`no answer: ${url}`));
    })
  );
  const ids = evaluations.map((e) => e.id).join();
  window.history.pushState({}, '', `/p/cards/compare?${query ?? `ids=${ids}`}`);
  render(<App />);
  return sent;
}

/** The names of the lines last drawn in the chart with this label. */
function drawn(label: RegExp): string[] {
  const host = screen.getByRole('img', { name: label });
  const call = plotly.react.mock.calls.filter(([element]) => element === host).at(-1);
  return (call?.[1] as { name: string }[]).map((trace) => trace.name);
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email: 'ana@bank.com', token: 'session-token' })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.localStorage.clear();
});

const V2 = evaluation(70, 2, 'july.csv', 0.791, 0.008);
const V3 = evaluation(71, 3, 'july.csv', 0.812, 0.009);

it('draws the curves of all the evaluations in the same chart', async () => {
  open([V2, V3]);
  await screen.findByRole('heading', { name: 'ROC curve' });

  await vi.waitFor(() =>
    expect(drawn(/^ROC curve/)).toEqual(['Random', 'July 2026 (v2)', 'July 2026 (v3)'])
  );
  // Bars of two groups become one chart for each group.
  expect(screen.getByRole('heading', { name: 'Score distribution: Events' })).toBeDefined();
  expect(screen.queryByText(/use different records/)).toBeNull();
});

it('hides an evaluation from the charts and the table, but never the last one', async () => {
  open([V2, V3]);
  await userEvent.click(await screen.findByRole('button', { name: 'July 2026 (v2)' }));

  await vi.waitFor(() => expect(drawn(/^ROC curve/)).toEqual(['Random', 'July 2026 (v3)']));
  const table = screen.getByRole('table', { name: 'KPIs side by side' });
  expect(within(table).queryByText('July 2026 (v2)')).toBeNull();
  expect(screen.getByRole('button', { name: 'July 2026 (v3)' })).toHaveProperty('disabled', true);
});

it('says what each version learned from and what tested it', async () => {
  open([V2, V3]);
  const table = await screen.findByRole('table', { name: 'Versions being compared' });
  const rows = within(table).getAllByRole('row').slice(1);
  await within(rows[1]).findByText('12,000 records');
  expect(within(rows[1]).getByText('1 Jan to 31 May 2026')).toBeDefined();
  expect(within(rows[1]).getByText('24,000 records')).toBeDefined();
  expect(within(rows[0]).getByText('Not recorded')).toBeDefined();
});

it('opens a report over the comparison, and comes back to it as it was', async () => {
  open([V2, V3]);
  await userEvent.click(await screen.findByRole('button', { name: 'July 2026 (v2)' }));
  await userEvent.click(screen.getByRole('button', { name: 'Open report: July 2026 (v2)' }));
  const first = await screen.findByRole('dialog', { name: 'Report: July 2026 (v2)' });
  expect(within(first).getByText('79.1%')).toBeDefined();

  await userEvent.click(within(first).getByRole('button', { name: 'See July 2026 (v3)' }));
  const second = await screen.findByRole('dialog', { name: 'Report: July 2026 (v3)' });
  expect(within(second).getByText('81.2%')).toBeDefined();
  expect(window.location.search).toBe('?ids=70%2C71&report=71');

  await userEvent.click(within(second).getByRole('button', { name: 'Close' }));
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(window.location.search).toBe('?ids=70%2C71');
  const toggle = screen.getByRole('button', { name: 'July 2026 (v2)' });
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
});

it('closes the report with the Back button of the browser', async () => {
  open([V2, V3]);
  await userEvent.click(await screen.findByRole('button', { name: 'Open report: July 2026 (v3)' }));
  await screen.findByRole('dialog');
  window.history.back();
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('table', { name: 'Versions being compared' })).toBeDefined();
});

it('stars the best value, also when lower is better, and never one that only describes', async () => {
  open([V2, V3]);
  const table = await screen.findByRole('table', { name: 'KPIs side by side' });
  const starred = (label: string) =>
    within(within(table).getByText(label).closest('tr')!)
      .getAllByRole('cell')
      .map((cell) => cell.textContent?.includes('★'));

  expect(starred('AUC')).toEqual([false, false, true]);
  expect(starred('Calibration error')).toEqual([false, true, false]);
  expect(starred('Event rate')).toEqual([false, false, false]);
  expect(starred('Recall')).toEqual([false, false, false]);
  expect(within(table).getByText('+2.1 pts')).toBeDefined();
});

it('can leave out the KPIs that are equal', async () => {
  open([V2, V3]);
  const table = await screen.findByRole('table', { name: 'KPIs side by side' });
  await userEvent.click(screen.getByLabelText('Show only the KPIs that differ'));

  expect(within(table).queryByText('Recall')).toBeNull();
  expect(within(table).getByText('AUC')).toBeDefined();
});

it('warns when the evaluations use different records', async () => {
  open([V2, evaluation(72, 2, 'august.csv', 0.803, 0.006)]);
  expect(await screen.findByText(/use different records/)).toBeDefined();
});

it('shows only the settings that differ, and how each version learned', async () => {
  open([V2, V3]);
  const table = await screen.findByRole('table', { name: 'Settings side by side' });
  expect(within(table).getByText('Tree depth')).toBeDefined();
  expect(within(table).queryByText('Learning rate')).toBeNull();
  await userEvent.click(screen.getByLabelText('Show also the 2 settings that are equal'));
  expect(within(table).getByText('Learning rate')).toBeDefined();

  await screen.findByRole('img', { name: /^Learning curves: AUC/ });
  await vi.waitFor(() =>
    expect(drawn(/^Learning curves: AUC/)).toEqual([
      'Version 2, validation',
      'Version 3, training',
      'Version 3, validation',
    ])
  );
});

it('says which differences could be luck', async () => {
  open([V2, V3]);
  const title = await screen.findByText('July 2026 (v3) against July 2026 (v2)');
  const panel = title.parentElement!;
  const line = (kpi: RegExp) => within(panel).getByText(kpi).closest('li')!.textContent;
  await within(panel).findByText('AUC');
  expect(line(/^AUC/)).toContain('Very likely better');
  expect(line(/^Calibration error/)).toContain('Could be luck');
});

it('follows a KPI over time, with its limit', async () => {
  open([V2, V3]);
  await screen.findByRole('img', { name: 'AUC of Default over time' });
  await vi.waitFor(() =>
    expect(drawn(/over time/)).toEqual([
      'Version 2',
      'Version 3',
      'Limit (>= 75%)',
      'July 2026 (v2)',
      'July 2026 (v3)',
    ])
  );
});

it.each(['2026-08-01', null])('draws no history when all are of %s', async (data_from) => {
  const august = HISTORY.evaluations.map((e) => ({ ...e, data_from }));
  const history = { ...HISTORY, evaluations: august };
  open([V2, V3], { extra: { '/api/projects/cards/models/default/history': history } });
  expect(
    await screen.findByText(/needs evaluations on records of two or more dates/)
  ).toBeDefined();
  expect(screen.queryByRole('img', { name: /over time/ })).toBeNull();
});

it('keeps the header of a table under the windows of the page', async () => {
  open([V2, V3]);
  const table = await screen.findByRole('table', { name: 'Versions being compared' });
  expect(getComputedStyle(table.parentElement!).isolation).toBe('isolate');
});

it('finds what the good runs have in common', async () => {
  open([V2, V3]);
  const table = () => screen.getByRole('table', { name: 'Passing runs, best first' });
  await screen.findByText('3 of 9 runs pass');
  expect(within(table()).getAllByRole('row')[1].textContent).toContain('Version 3');

  // The box follows the KPI until someone makes their own choice.
  await userEvent.click(screen.getByRole('button', { name: 'Shallow trees' }));
  expect(within(table()).queryByText('Version 3')).toBeNull();
  const top = screen.getByRole('slider', { name: 'Tree depth, top of what is kept' });
  top.focus();
  await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
  expect(screen.getByText('4 of 9 runs pass')).toBeDefined();
  await userEvent.keyboard('{Escape}');
  expect(screen.getByText('All 9 runs')).toBeDefined();
});

it('keeps the other charts when the training runs do not answer', async () => {
  open([V2, V3], { extra: { '/api/projects/cards/models/default/runs': 'down' } });
  expect((await screen.findAllByText('MLflow is asleep.')).length).toBe(3);
  expect(screen.getByRole('table', { name: 'KPIs side by side' })).toBeDefined();
  expect(screen.getByRole('heading', { name: 'ROC curve' })).toBeDefined();
});

it('adds a chart by its picture and saves the comparison', async () => {
  const sent = open([V2, V3]);
  await userEvent.click(await screen.findByRole('button', { name: 'Add a chart' }));
  await userEvent.click(screen.getByRole('radio', { name: 'One KPI against another' }));
  await userEvent.click(screen.getByRole('button', { name: 'Add chart' }));
  expect(await screen.findByRole('img', { name: /^Recall against|against Recall/ })).toBeDefined();

  await userEvent.click(screen.getByRole('button', { name: 'Remove the chart Curves' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save this comparison' }));
  await userEvent.type(screen.getByLabelText('Name'), 'July race');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByRole('heading', { name: 'July race' })).toBeDefined();
  expect(window.location.search).toBe('?saved=5');
  expect(sent[0].body.settings).toMatchObject({ evaluations: [70, 71], baseline: 70, hidden: [] });
  expect(sent[0].body.settings.charts).toContain('scatter');
  expect(sent[0].body.settings.charts).not.toContain('curves');
});

it('opens a saved comparison as it was, and saves what changed', async () => {
  const sent = open([V2, V3], { query: 'saved=5' });
  expect(await screen.findByRole('heading', { name: 'July race' })).toBeDefined();
  expect(await screen.findByRole('table', { name: 'KPIs side by side' })).toBeDefined();
  expect(screen.queryByRole('heading', { name: 'ROC curve' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Saved' })).toHaveProperty('disabled', true);

  await userEvent.click(screen.getByRole('button', { name: 'July 2026 (v3)' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByRole('button', { name: 'Saved' });
  expect(sent[0]).toMatchObject({ method: 'PATCH', body: { settings: { hidden: [71] } } });
});

it('lets a viewer look but not save', async () => {
  open([V2, V3], { role: 'viewer' });
  expect(await screen.findByRole('button', { name: 'Add a chart' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Save this comparison' })).toBeNull();
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { App } from '../../App';

vi.mock('@michelangelo-ai/rpc', () => ({
  request: vi.fn(() => Promise.resolve({ projectList: { items: [] } })),
  normalizeTranscoderError: vi.fn(() => null),
}));

const react = vi.fn(() => Promise.resolve());
vi.mock('plotly.js-dist-min', () => ({ react, purge: vi.fn() }));

const MODEL_TYPES = [
  {
    name: 'binary',
    label: 'Binary target (0/1)',
    columns: { y_true: 'observed', y_score: 'probability' },
    kpis: [],
    graphics: [],
  },
];

const REPORT = {
  model_type: 'binary',
  rows: 2000,
  kpis: [{ name: 'binary.roc', label: 'ROC', summary: { auc: 0.8712, gini: 0.7424 } }],
  figures: [
    {
      name: 'binary.roc_curve',
      title: 'ROC curve',
      kpi: 'binary.roc',
      figure: { data: [{}], layout: {} },
    },
  ],
  skipped: [],
};

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

async function openPageAndUpload() {
  window.history.replaceState(null, '', '/model-performance');
  render(<App />);
  await screen.findByText(/columns y_true, y_score/);
  const file = new File(['y_true,y_score\n1,0.9\n'], 'scores.csv', { type: 'text/csv' });
  await userEvent.upload(screen.getByLabelText('Scored dataset (CSV)'), file);
  await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
}

it('shows the KPIs and graphics returned for an uploaded dataset', async () => {
  const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
    url.endsWith('/kpi/model-types') ? json(MODEL_TYPES) : json(REPORT)
  );
  vi.stubGlobal('fetch', fetchMock);

  await openPageAndUpload();

  expect(await screen.findByText('0.871')).toBeTruthy();
  expect(screen.getByText('AUC')).toBeTruthy();
  expect(screen.getByText(/2,000 rows evaluated/)).toBeTruthy();
  expect(await screen.findByRole('img', { name: 'ROC curve' })).toBeTruthy();
  await vi.waitFor(() => expect(react).toHaveBeenCalled());

  const sent = fetchMock.mock.calls.find(([url]) => url.endsWith('/kpi/evaluate'))?.[1]?.body;
  // cast: the evaluate call always sends FormData
  const form = sent as FormData;
  expect(form.get('model_type')).toBe('binary');
  expect(form.get('threshold')).toBe('0.5');
});

it('shows the reason when the dataset is rejected', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.endsWith('/kpi/model-types')
        ? json(MODEL_TYPES)
        : json({ detail: 'y_true must contain only 0 and 1' }, 422)
    )
  );

  await openPageAndUpload();

  expect(await screen.findByText('y_true must contain only 0 and 1')).toBeTruthy();
});

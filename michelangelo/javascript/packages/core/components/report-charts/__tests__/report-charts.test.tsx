import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { buildWrapper } from '#core/test/wrappers/build-wrapper';
import { getBaseProviderWrapper } from '#core/test/wrappers/get-base-provider-wrapper';
import { createReportCharts } from '../__fixtures__/report-charts';
import { ReportCharts } from '../report-charts';

const plotly = vi.hoisted(() => ({
  react: vi.fn((..._args: unknown[]) => Promise.resolve()),
  purge: vi.fn(),
}));
vi.mock('plotly.js-dist-min', () => plotly);

const leaflet = vi.hoisted(() => ({
  map: vi.fn(),
  tileLayer: vi.fn(),
  circleMarker: vi.fn((..._args: unknown[]) => ({})),
  latLngBounds: vi.fn((positions: unknown) => positions),
  fitBounds: vi.fn(),
}));
vi.mock('leaflet', () => ({ default: leaflet }));

beforeEach(() => {
  vi.clearAllMocks();
  leaflet.map.mockReturnValue({
    setView: vi.fn(),
    fitBounds: leaflet.fitBounds,
    invalidateSize: vi.fn(),
    remove: vi.fn(),
  });
  leaflet.tileLayer.mockReturnValue({ addTo: vi.fn() });
  leaflet.circleMarker.mockImplementation(() => ({
    bindPopup: vi.fn().mockReturnThis(),
    addTo: vi.fn(),
  }));
});

it('shows the KPI table with readable headings and rounded values', () => {
  render(<ReportCharts charts={createReportCharts()} />, buildWrapper([getBaseProviderWrapper()]));
  const table = within(screen.getByRole('region', { name: 'Metrics' }));
  expect(table.getByRole('columnheader', { name: 'Top decile lift' })).toBeInTheDocument();
  expect(table.getByRole('columnheader', { name: 'KS' })).toBeInTheDocument();
  expect(table.getByRole('cell', { name: '0.262' })).toBeInTheDocument();
  expect(table.getByRole('cell', { name: 'GLOBAL' })).toBeInTheDocument();
});

it('draws only the lines of the selected segments', async () => {
  render(<ReportCharts charts={createReportCharts()} />, buildWrapper([getBaseProviderWrapper()]));
  await vi.waitFor(() => expect(plotly.react).toHaveBeenCalled());
  // cast: the mock records Plotly's arguments as unknown
  const traces = plotly.react.mock.calls.at(-1)?.[1] as { name: string; x: number[] }[];
  expect(traces.map((trace) => trace.name)).toEqual(['GLOBAL']);
  expect(traces[0].x).toEqual([0, 1]);
});

it('shows the confusion matrix of the selected segment', () => {
  render(<ReportCharts charts={createReportCharts()} />, buildWrapper([getBaseProviderWrapper()]));
  const matrix = within(screen.getByRole('region', { name: 'Confusion Matrix' }));
  expect(matrix.getByText('GLOBAL, t=0.500')).toBeInTheDocument();
  expect(matrix.getByText('2,027')).toBeInTheDocument();
});

it('draws a point chart with longitude and latitude axes on a map', async () => {
  render(<ReportCharts charts={createReportCharts()} />, buildWrapper([getBaseProviderWrapper()]));
  await vi.waitFor(() => expect(leaflet.circleMarker).toHaveBeenCalledTimes(3));
  expect(leaflet.circleMarker.mock.calls[0][0]).toEqual([19.43, -99.13]);
  expect(leaflet.tileLayer.mock.calls[0][0]).toContain('openstreetmap.org');
  expect(leaflet.fitBounds).toHaveBeenCalled();
  expect(plotly.react).toHaveBeenCalledTimes(1);
});

it('hides a group of map points when its legend entry is switched off', async () => {
  render(<ReportCharts charts={createReportCharts()} />, buildWrapper([getBaseProviderWrapper()]));
  await vi.waitFor(() => expect(leaflet.circleMarker).toHaveBeenCalledTimes(3));
  leaflet.circleMarker.mockClear();

  await userEvent.click(screen.getByRole('button', { name: '0 (2)' }));

  await vi.waitFor(() => expect(leaflet.circleMarker).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: '0 (2)' })).toHaveAttribute('aria-pressed', 'false');
});

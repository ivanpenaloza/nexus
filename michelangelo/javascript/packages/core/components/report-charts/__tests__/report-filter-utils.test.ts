import {
  createSegmentedLineChart,
  createSegmentedMatrixChart,
  createSegmentFilterChart,
  createThresholdFilterChart,
} from '../__fixtures__/report-charts';
import {
  closestTo,
  filterDatasets,
  filterMatrices,
  getInitialSelection,
} from '../utils/report-filter-utils';

describe('getInitialSelection', () => {
  it("starts on each segment filter's own default and the threshold nearest 0.5", () => {
    const charts = [
      createSegmentFilterChart(),
      createThresholdFilterChart(),
      createSegmentedLineChart(),
    ];

    expect(getInitialSelection(charts)).toEqual({
      segments: { segment: ['GLOBAL'] },
      thresholds: { threshold: 0.48 },
    });
  });

  it('falls back to the first segment when the filter names no default', () => {
    const chart = createSegmentFilterChart();
    chart.filter = { ...chart.filter, selectedSegmentValues: [] };

    expect(getInitialSelection([chart]).segments).toEqual({ segment: ['GLOBAL'] });
  });
});

describe('filterDatasets', () => {
  it('keeps the selected segments and anything not tagged with a segment', () => {
    const chart = createSegmentedLineChart();
    const selection = { segments: { segment: ['north'] }, thresholds: {} };

    const kept = filterDatasets(chart.lineChart?.lines, chart, selection);

    expect(kept.map((dataset) => dataset.lineName)).toEqual(['north', 'reference']);
  });

  it('keeps everything when the chart is not in a segment filter group', () => {
    const chart = createSegmentedLineChart({ filterGroup: [] });
    const selection = { segments: { segment: ['north'] }, thresholds: {} };

    expect(filterDatasets(chart.lineChart?.lines, chart, selection)).toHaveLength(3);
  });
});

describe('filterMatrices', () => {
  it('returns the matrix of each selected segment at the selected threshold', () => {
    const selection = {
      segments: { segment: ['GLOBAL', 'north'] },
      thresholds: { threshold: 0.48 },
    };

    const kept = filterMatrices(createSegmentedMatrixChart(), selection);

    expect(kept.map((matrix) => matrix.name)).toEqual(['global mid', 'north mid']);
  });
});

describe('closestTo', () => {
  it('picks the nearest value and survives an empty list', () => {
    expect(closestTo([0.1, 0.6, 0.45], 0.5)).toBe(0.45);
    expect(closestTo([], 0.5)).toBe(0.5);
  });
});

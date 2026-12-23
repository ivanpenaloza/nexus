import type { ReportChart } from '../types';

export function createSegmentFilterChart(overrides: Partial<ReportChart> = {}): ReportChart {
  return {
    ...{
      chartType: 'CHART_TYPE_FILTER',
      filter: {
        filterId: 'segment',
        filterType: 'FILTER_TYPE_MULTI_SEGMENT',
        segmentValues: ['GLOBAL', 'north', 'south'],
        selectedSegmentValues: ['GLOBAL'],
      },
    },
    ...overrides,
  };
}

export function createThresholdFilterChart(overrides: Partial<ReportChart> = {}): ReportChart {
  return {
    ...{
      chartType: 'CHART_TYPE_FILTER',
      filter: {
        filterId: 'threshold',
        filterType: 'FILTER_TYPE_THRESHOLD',
        filterValues: [0.2, 0.48, 0.9],
      },
    },
    ...overrides,
  };
}

export function createSegmentedLineChart(overrides: Partial<ReportChart> = {}): ReportChart {
  return {
    ...{
      chartType: 'CHART_TYPE_buildLineChart()',
      filterGroup: ['segment'],
      lineChart: {
        lines: [
          { lineName: 'global', filterValue: [{ strValue: 'GLOBAL' }] },
          { lineName: 'north', filterValue: [{ strValue: 'north' }] },
          { lineName: 'reference' },
        ],
      },
    },
    ...overrides,
  };
}

export function createSegmentedMatrixChart(overrides: Partial<ReportChart> = {}): ReportChart {
  return {
    ...{
      chartType: 'CHART_TYPE_CONFUSION_MATRIX',
      filterGroup: ['threshold', 'segment'],
      confusionMatrix: {
        matrixSeries: [
          {
            matrices: [
              { name: 'global low', filterValues: [{ number: 0.2 }, { strValue: 'GLOBAL' }] },
              { name: 'global mid', filterValues: [{ number: 0.48 }, { strValue: 'GLOBAL' }] },
            ],
          },
          {
            matrices: [
              { name: 'north mid', filterValues: [{ number: 0.48 }, { strValue: 'north' }] },
            ],
          },
        ],
      },
    },
    ...overrides,
  };
}

/** A small report with one chart of each kind Studio draws. */
export function createReportCharts(extra: ReportChart[] = []): ReportChart[] {
  return [
    ...[
      {
        chartType: 'CHART_TYPE_TABLE',
        title: 'Metrics',
        table: {
          columnNames: ['region', 'ks', 'top_decile_lift'],
          rows: [
            { values: [{ strValue: 'GLOBAL', number: 0 }, { number: 0.2623 }, { number: 1.805 }] },
          ],
        },
      },
      {
        chartType: 'CHART_TYPE_FILTER',
        title: 'Segment Filter',
        filter: {
          filterId: 'segment',
          filterType: 'FILTER_TYPE_MULTI_SEGMENT',
          segmentValues: ['GLOBAL', 'north'],
          selectedSegmentValues: ['GLOBAL'],
        },
      },
      {
        chartType: 'CHART_TYPE_LINE_CHART',
        title: 'ROC Curve',
        filterGroup: ['segment'],
        lineChart: {
          xAxis: 'False Positive Rate',
          yAxis: 'True Positive Rate',
          lines: [
            {
              lineName: 'GLOBAL',
              filterValue: [{ strValue: 'GLOBAL' }],
              points: [{}, { x: 1, y: 1 }],
            },
            {
              lineName: 'north',
              filterValue: [{ strValue: 'north' }],
              points: [{}, { x: 1, y: 1 }],
            },
          ],
        },
      },
      {
        chartType: 'CHART_TYPE_CONFUSION_MATRIX',
        title: 'Confusion Matrix',
        filterGroup: ['segment'],
        confusionMatrix: {
          matrixSeries: [
            {
              matrices: [
                {
                  name: 't=0.500',
                  filterValues: [{ number: 0.5 }, { strValue: 'GLOBAL' }],
                  matrixRows: [
                    {
                      cells: [
                        { strValue: 'TP', number: 153 },
                        { strValue: 'FN', number: 692 },
                      ],
                    },
                    {
                      cells: [
                        { strValue: 'FP', number: 180 },
                        { strValue: 'TN', number: 2027 },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
      {
        chartType: 'CHART_TYPE_POINT_CHART',
        title: 'Map by defaulted',
        pointChart: {
          xAxis: 'longitude',
          yAxis: 'latitude',
          pointSets: [
            {
              lineName: '0',
              points: [
                { x: -99.13, y: 19.43, pointLabel: 'C001', pointMetadata: { score: '0.12' } },
                { x: -99.2, y: 19.5, pointLabel: 'C002' },
              ],
            },
            { lineName: '1', points: [{ x: -100.3, y: 25.7, pointLabel: 'C003' }] },
          ],
        },
      },
    ],
    ...extra,
  ];
}

import { useMemo } from 'react';

import { CHART_TYPE } from './constants';
import { ReportPlotlyChart } from './report-plotly-chart';
import { useSeriesColors } from './use-series-colors';
import { filterDatasets } from './utils/report-filter-utils';

import type { PlotlyJson, ReportChartProps } from './types';

const TRACE_BY_TYPE: Record<string, PlotlyJson> = {
  [CHART_TYPE.LINE]: { type: 'scatter', mode: 'lines' },
  [CHART_TYPE.BAR]: { type: 'bar' },
  [CHART_TYPE.POINT]: { type: 'scattergl', mode: 'markers' },
};

/** Line, bar and scatter charts: one trace per dataset left after the segment filters. */
export function ReportSeriesChart({ chart, selection }: ReportChartProps) {
  const colors = useSeriesColors();
  const body = chart.lineChart ?? chart.barChart ?? chart.pointChart;
  const all = chart.lineChart?.lines ?? chart.barChart?.bars ?? chart.pointChart?.pointSets;
  const datasets = useMemo(() => filterDatasets(all, chart, selection), [all, chart, selection]);

  const data = useMemo(
    () =>
      datasets.map((dataset, index) => ({
        ...TRACE_BY_TYPE[chart.chartType ?? CHART_TYPE.LINE],
        name: dataset.lineName ?? '',
        // Protobuf JSON leaves out zeros, so a missing coordinate is 0.
        x: (dataset.points ?? []).map((point) => point.x ?? 0),
        y: (dataset.points ?? []).map((point) => point.y ?? 0),
        text: (dataset.points ?? []).map((point) => point.pointLabel ?? ''),
        line: { color: colors[index % colors.length], width: 2 },
        marker: { color: colors[index % colors.length] },
      })),
    [datasets, chart.chartType, colors]
  );
  const layout = useMemo(
    () => ({
      barmode: 'group',
      showlegend: datasets.length > 1,
      xaxis: { title: { text: body?.xAxis ?? '' } },
      yaxis: { title: { text: body?.yAxis ?? '' } },
    }),
    [datasets.length, body?.xAxis, body?.yAxis]
  );

  return <ReportPlotlyChart title={chart.title ?? ''} data={data} layout={layout} />;
}

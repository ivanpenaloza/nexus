import { useMemo } from 'react';

import { REFERENCE_LINE, SERIES } from '../theme/chart-colors';
import { Plot } from './plot';

import type { XyChart as XyChartSpec } from '../api/types';

/** Lines that are there to compare against, not data: drawn grey and dashed. */
export function isReference(seriesName: string): boolean {
  return /^(random|perfect)/i.test(seriesName);
}

/** Bars are named things (deciles, classes): label every one. */
export function hasCategories(chart: XyChartSpec): boolean {
  return (
    chart.series.some((s) => s.x.some((x) => typeof x === 'string')) ||
    (chart.type === 'bar' && chart.series[0].x.length <= 12)
  );
}

function traces(chart: XyChartSpec) {
  let slot = 0;
  return chart.series.map((series) => {
    const reference = isReference(series.name);
    const color = reference ? REFERENCE_LINE : SERIES[slot++ % SERIES.length];
    const base = { name: series.name, x: series.x, y: series.y };
    if (chart.type === 'bar') {
      return { ...base, type: 'bar' as const, marker: { color } };
    }
    if (chart.type === 'scatter' && !reference) {
      return {
        ...base,
        type: 'scattergl' as const,
        mode: 'markers' as const,
        marker: { color, size: 6, opacity: 0.55 },
      };
    }
    return {
      ...base,
      type: 'scatter' as const,
      mode: 'lines' as const,
      line: { color, width: 2, dash: reference ? ('dash' as const) : ('solid' as const) },
      hoverinfo: reference ? ('skip' as const) : undefined,
    };
  });
}

/** A line, bar or scatter chart. Hovering shows the values; the legend names the series. */
export function XyChart({ chart }: { chart: XyChartSpec }) {
  const data = useMemo(() => traces(chart), [chart]);
  return (
    <Plot
      label={`${chart.title}: ${chart.y_axis} against ${chart.x_axis}`}
      data={data}
      xTitle={chart.x_axis}
      yTitle={chart.y_axis}
      hasLegend={chart.series.length > 1}
      hover={chart.type === 'line' ? 'x unified' : 'closest'}
      isCategories={hasCategories(chart)}
    />
  );
}

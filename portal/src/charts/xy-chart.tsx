import { useEffect, useRef } from 'react';

import { BANAMEX_FONT_FAMILY } from '../theme/banamex-theme';
import { GRID, REFERENCE_LINE, SERIES, TEXT, TEXT_MUTED } from '../theme/chart-colors';

import type { XyChart as XyChartSpec } from '../api/types';

// Lines that are there to compare against, not data: drawn grey and dashed.
const REFERENCE_NAMES = /^(random|perfect)/i;
const HEIGHT = 320;

function traces(chart: XyChartSpec) {
  let slot = 0;
  return chart.series.map((series) => {
    const isReference = REFERENCE_NAMES.test(series.name);
    const color = isReference ? REFERENCE_LINE : SERIES[slot++ % SERIES.length];
    const base = { name: series.name, x: series.x, y: series.y };
    if (chart.type === 'bar') {
      return { ...base, type: 'bar' as const, marker: { color } };
    }
    if (chart.type === 'scatter' && !isReference) {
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
      line: { color, width: 2, dash: isReference ? ('dash' as const) : ('solid' as const) },
      hoverinfo: isReference ? ('skip' as const) : undefined,
    };
  });
}

/** A line, bar or scatter chart. Hovering shows the values; the legend names the series. */
export function XyChart({ chart }: { chart: XyChartSpec }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    let purge: (() => void) | undefined;

    void import('plotly.js-dist-min').then(({ default: Plotly }) => {
      if (cancelled) return;
      const axis = {
        gridcolor: GRID,
        linecolor: GRID,
        zerolinecolor: GRID,
        tickfont: { color: TEXT_MUTED, size: 12 },
        title: { font: { color: TEXT_MUTED, size: 12 }, standoff: 8 },
        automargin: true,
      };
      // Bars are named things (deciles, classes): label every one.
      const isCategories =
        chart.series.some((s) => s.x.some((x) => typeof x === 'string')) ||
        (chart.type === 'bar' && chart.series[0].x.length <= 12);
      void Plotly.newPlot(
        element,
        traces(chart),
        {
          height: HEIGHT,
          margin: { t: 8, r: 12, b: 44, l: 52 },
          font: { family: BANAMEX_FONT_FAMILY, color: TEXT },
          paper_bgcolor: 'rgba(0,0,0,0)',
          plot_bgcolor: 'rgba(0,0,0,0)',
          showlegend: chart.series.length > 1,
          legend: { orientation: 'h', y: -0.22, font: { color: TEXT, size: 12 } },
          hovermode: chart.type === 'line' ? 'x unified' : 'closest',
          bargap: 0.25,
          bargroupgap: 0.08,
          xaxis: {
            ...axis,
            title: { ...axis.title, text: chart.x_axis },
            type: isCategories ? 'category' : undefined,
          },
          yaxis: { ...axis, title: { ...axis.title, text: chart.y_axis } },
        },
        { displayModeBar: false, responsive: true }
      );
      purge = () => Plotly.purge(element);
    });

    return () => {
      cancelled = true;
      purge?.();
    };
  }, [chart]);

  return (
    <div
      ref={host}
      role="img"
      aria-label={`${chart.title}: ${chart.y_axis} against ${chart.x_axis}`}
      style={{ minHeight: HEIGHT }}
    />
  );
}

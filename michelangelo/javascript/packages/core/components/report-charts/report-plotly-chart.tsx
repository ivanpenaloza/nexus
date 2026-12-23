import { useEffect, useRef } from 'react';
import { useStyletron } from 'baseui';

import { CHART_HEIGHT } from './constants';

import type { PlotlyJson } from './types';

const CONFIG = { displayModeBar: false, responsive: true };

/**
 * Draws Plotly traces with the app's typography and colours.
 * Plotly is large, so it is loaded only when a chart is on screen.
 */
export function ReportPlotlyChart({
  title,
  data,
  layout,
}: {
  title: string;
  data: PlotlyJson[];
  layout: PlotlyJson;
}) {
  const [, theme] = useStyletron();
  const container = useRef<HTMLDivElement>(null);
  const fontFamily = theme.typography.ParagraphSmall.fontFamily;
  const textColor = theme.colors.contentPrimary;
  const gridColor = theme.colors.borderOpaque;

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let cancelled = false;
    let purge: (() => void) | undefined;
    const axis = { gridcolor: gridColor, linecolor: gridColor, zeroline: false };
    // cast: layout sections arrive as plain JSON; each one is an object when present
    const section = (name: string) => (layout[name] as PlotlyJson | undefined) ?? {};

    void import('plotly.js-dist-min').then((Plotly) => {
      if (cancelled) return;
      void Plotly.react(
        element,
        // cast: traces are built as plain JSON that already follows Plotly's schema
        data as Plotly.Data[],
        {
          font: { family: String(fontFamily), color: textColor },
          paper_bgcolor: 'rgba(0,0,0,0)',
          plot_bgcolor: 'rgba(0,0,0,0)',
          margin: { l: 56, r: 16, t: 16, b: 88 },
          legend: { orientation: 'h', yanchor: 'top', y: -0.22 },
          ...layout,
          xaxis: { ...axis, ...section('xaxis') },
          yaxis: { ...axis, ...section('yaxis') },
        },
        CONFIG
      );
      purge = () => Plotly.purge(element);
    });

    return () => {
      cancelled = true;
      purge?.();
    };
  }, [data, layout, fontFamily, textColor, gridColor]);

  return <div ref={container} role="img" aria-label={title} style={{ height: CHART_HEIGHT }} />;
}

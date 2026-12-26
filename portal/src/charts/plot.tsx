import { useEffect, useRef } from 'react';

import { NEXUS_FONT_FAMILY } from '../theme/nexus-theme';
import { GRID, TEXT, TEXT_MUTED } from '../theme/chart-colors';

import type { Data } from 'plotly.js-dist-min';

/** How tall the charts are, so that cards beside each other match. */
export const CHART_HEIGHT = 320;

/** A Plotly chart in the Nexus look. New data redraws it in place. */
export function Plot(props: {
  label: string;
  data: Data[];
  xTitle: string;
  yTitle: string;
  hasLegend: boolean;
  hover: 'x unified' | 'closest';
  /** Name every horizontal value instead of drawing a number scale. */
  isCategories?: boolean;
  xFormat?: string;
  yFormat?: string;
}) {
  const { data, xTitle, yTitle, hasLegend, hover, isCategories, xFormat, yFormat } = props;
  const host = useRef<HTMLDivElement>(null);
  const purge = useRef<(element: HTMLElement) => void>();

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;

    void import('plotly.js-dist-min').then(({ default: Plotly }) => {
      if (cancelled) return;
      purge.current = Plotly.purge;
      const axis = {
        gridcolor: GRID,
        linecolor: GRID,
        zerolinecolor: GRID,
        tickfont: { color: TEXT_MUTED, size: 12 },
        automargin: true,
      };
      const title = { font: { color: TEXT_MUTED, size: 12 }, standoff: 8 };
      void Plotly.react(
        element,
        data,
        {
          height: CHART_HEIGHT,
          margin: { t: 8, r: 12, b: 44, l: 52 },
          font: { family: NEXUS_FONT_FAMILY, color: TEXT },
          paper_bgcolor: 'rgba(0,0,0,0)',
          plot_bgcolor: 'rgba(0,0,0,0)',
          showlegend: hasLegend,
          legend: { orientation: 'h', y: -0.22, font: { color: TEXT, size: 12 } },
          hovermode: hover,
          bargap: 0.25,
          bargroupgap: 0.08,
          // Keeps the zoom of the reader when only the colours or the runs change.
          uirevision: `${xTitle}|${yTitle}`,
          xaxis: {
            ...axis,
            title: { ...title, text: xTitle },
            type: isCategories ? 'category' : undefined,
            tickformat: xFormat,
          },
          yaxis: { ...axis, title: { ...title, text: yTitle }, tickformat: yFormat },
        },
        { displayModeBar: false, responsive: true }
      );
    });

    return () => {
      cancelled = true;
    };
  }, [data, xTitle, yTitle, hasLegend, hover, isCategories, xFormat, yFormat]);

  useEffect(() => {
    const element = host.current;
    return () => {
      if (element) purge.current?.(element);
    };
  }, []);

  return (
    <div
      ref={host}
      data-chart // printing waits until it is drawn
      role="img"
      aria-label={props.label}
      style={{ minHeight: CHART_HEIGHT }}
    />
  );
}

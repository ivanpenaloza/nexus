import { useEffect, useRef } from 'react';

import type { PlotlyFigureSpec } from './types';

// The toolbar is hidden because it sits on top of the chart title; hover and zoom still work.
const CONFIG = { displayModeBar: false, responsive: true };

/** Draws one Plotly figure. Plotly is large, so it is loaded only when a figure is shown. */
export function PlotlyFigure({ figure, title }: { figure: PlotlyFigureSpec; title: string }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let cancelled = false;
    let purge: (() => void) | undefined;

    void import('plotly.js-dist-min').then((Plotly) => {
      if (cancelled) return;
      // cast: the API returns plain JSON that already follows Plotly's figure schema
      void Plotly.react(element, figure.data as Plotly.Data[], figure.layout, CONFIG);
      purge = () => Plotly.purge(element);
    });

    return () => {
      cancelled = true;
      purge?.();
    };
  }, [figure]);

  return <div ref={container} role="img" aria-label={title} style={{ height: '380px' }} />;
}

import { hasCategories, isReference } from '../charts/xy-chart';
import { REFERENCE_LINE } from '../theme/chart-colors';

import type { Data } from 'plotly.js-dist-min';
import type { Series, XyChart } from '../api/types';
import type { Run } from './runs';

/** The same chart of several runs, drawn on one pair of axes. */
export type Overlay = {
  key: string;
  title: string;
  description: string;
  spec: XyChart;
  /** The lines or bars, each with the run it belongs to. Reference lines belong to none. */
  traces: { run: Run | undefined; series: Series; name: string; dash: 'solid' | 'dot' | 'dash' }[];
};

const DASHES = ['solid', 'dot'] as const;

/** Joins the line and bar charts that the runs share, one overlay for each. */
export function overlays(runs: Run[]): Overlay[] {
  const found = new Map<string, { spec: XyChart; parts: { run: Run; chart: XyChart }[] }>();
  for (const run of runs) {
    for (const chart of run.report.charts) {
      if (chart.type !== 'line' && chart.type !== 'bar') continue;
      const key = `${chart.graphic}|${chart.title}`;
      const entry = found.get(key) ?? { spec: chart, parts: [] };
      entry.parts.push({ run, chart });
      found.set(key, entry);
    }
  }

  return [...found].flatMap(([key, { spec, parts }]) => {
    const measured = [
      ...new Set(
        parts.flatMap(({ chart }) =>
          chart.series.map((s) => s.name).filter((name) => !isReference(name))
        )
      ),
    ];
    // Two line styles can share a chart. Bars, or more kinds of line, get a chart per kind.
    const groups =
      measured.length > 1 && (spec.type === 'bar' || measured.length > DASHES.length)
        ? measured.map((name) => [name])
        : [measured];

    return groups.map((names) => ({
      key: `${key}|${names.join()}`,
      title: groups.length > 1 ? `${spec.title}: ${names[0]}` : spec.title,
      description: spec.description,
      spec,
      traces: [
        ...references(parts),
        ...parts.flatMap(({ run, chart }) =>
          names.flatMap((name, index) => {
            const series = chart.series.find((s) => s.name === name);
            if (!series) return [];
            const label = names.length > 1 ? `${run.label}: ${name}` : run.label;
            return { run, series, name: label, dash: DASHES[index] };
          })
        ),
      ],
    }));
  });
}

/** A reference line that is equal for all the runs is drawn once. */
function references(parts: { run: Run; chart: XyChart }[]): Overlay['traces'] {
  const lines = parts.flatMap(({ run, chart }) =>
    chart.series.filter((s) => isReference(s.name)).map((series) => ({ run, series }))
  );
  const distinct = new Map(lines.map((line) => [JSON.stringify(line.series), line]));
  const isShared = (name: string) =>
    [...distinct.values()].filter((line) => line.series.name === name).length === 1;
  return [...distinct.values()].map(({ run, series }) => ({
    run: undefined,
    series,
    name: isShared(series.name) ? series.name : `${series.name}, ${run.label}`,
    dash: 'dash',
  }));
}

/** The overlay for Plotly. With a highlighted run, the others fade. */
export function plotData(overlay: Overlay, highlight: number | undefined): Data[] {
  // Bars side by side stop being readable when there are many: an outline replaces them.
  const isBars = overlay.spec.type === 'bar' && hasCategories(overlay.spec);
  return overlay.traces.map(({ run, series, name, dash }) => {
    const color = run?.color ?? REFERENCE_LINE;
    const base = {
      name,
      x: series.x,
      y: series.y,
      opacity: !run || highlight === undefined || highlight === run.id ? 1 : 0.15,
    };
    if (isBars && run) return { ...base, type: 'bar' as const, marker: { color } };
    return {
      ...base,
      type: 'scatter' as const,
      mode: 'lines' as const,
      line: {
        color,
        dash,
        width: run && highlight === run.id ? 3.5 : 2,
        shape: overlay.spec.type === 'bar' ? ('hvh' as const) : ('linear' as const),
      },
      hoverinfo: run ? undefined : ('skip' as const),
    };
  });
}

import { useMemo } from 'react';

import { HeatmapChart } from '../charts/heatmap-chart';
import { Plot } from '../charts/plot';
import { hasCategories } from '../charts/xy-chart';
import { ChartGrid, ChartPanel, NothingToDraw } from './chart-panel';
import { overlays, plotData } from './overlay';

import type { ChartProps } from './chart-panel';
import type { Overlay } from './overlay';

/** ROC, precision and recall, calibration...: each curve with a line for every evaluation. */
export function Curves({ runs, highlight }: ChartProps) {
  const curves = useMemo(() => overlays(runs), [runs]);
  if (!curves.length) return <NothingToDraw>These evaluations have no curves.</NothingToDraw>;
  return (
    <ChartGrid narrowest={480}>
      {curves.map((overlay) => (
        <OverlayChart key={overlay.key} overlay={overlay} highlight={highlight} />
      ))}
    </ChartGrid>
  );
}

function OverlayChart(props: { overlay: Overlay; highlight: number | undefined }) {
  const { overlay, highlight } = props;
  const { spec } = overlay;
  const data = useMemo(() => plotData(overlay, highlight), [overlay, highlight]);
  return (
    <ChartPanel title={overlay.title} about={overlay.description}>
      <Plot
        label={`${overlay.title}: ${spec.y_axis} against ${spec.x_axis}, one line for each evaluation`}
        data={data}
        xTitle={spec.x_axis}
        yTitle={spec.y_axis}
        hasLegend
        hover={spec.type === 'line' ? 'x unified' : 'closest'}
        isCategories={hasCategories(spec)}
      />
    </ChartPanel>
  );
}

export function ConfusionMatrices({ runs }: ChartProps) {
  const matrices = runs.flatMap((run) =>
    run.report.charts.flatMap((chart) => (chart.type === 'heatmap' ? { run, chart } : []))
  );
  if (!matrices.length) {
    return <NothingToDraw>Only models that choose between classes have one.</NothingToDraw>;
  }
  return (
    <ChartGrid narrowest={330}>
      {matrices.map(({ run, chart }) => (
        <ChartPanel key={`${run.id}|${chart.title}`} title={run.label}>
          <HeatmapChart chart={{ ...chart, title: `${chart.title}, ${run.label}` }} />
        </ChartPanel>
      ))}
    </ChartGrid>
  );
}

import { styled } from 'baseui/styles';
import { LabelSmall, ParagraphSmall } from 'baseui/typography';

import { PlotlyFigure } from './plotly-figure';

import type { EvaluationReport } from './types';

/** KPI tiles followed by one panel per graphic, in the order the KPI API returned them. */
export function ModelPerformanceReport({ report }: { report: EvaluationReport }) {
  const tiles = report.kpis.flatMap((kpi) =>
    Object.entries(kpi.summary).map(([metric, value]) => ({
      key: `${kpi.name}.${metric}`,
      metric,
      value,
    }))
  );
  return (
    <>
      <ParagraphSmall color="contentSecondary">
        {report.rows.toLocaleString()} rows evaluated.
        {report.skipped.map((item) => ` ${item.label} was skipped: ${item.reason}.`)}
      </ParagraphSmall>
      <KpiTileGrid aria-label="KPIs">
        {tiles.map((tile) => (
          <KpiTile key={tile.key}>
            <LabelSmall color="contentSecondary">{metricLabel(tile.metric)}</LabelSmall>
            <KpiValue>{formatValue(tile.value)}</KpiValue>
          </KpiTile>
        ))}
      </KpiTileGrid>
      <FigureGrid>
        {report.figures.map((item) => (
          <FigurePanel key={item.name}>
            <PlotlyFigure figure={item.figure} title={item.title} />
          </FigurePanel>
        ))}
      </FigureGrid>
    </>
  );
}

const ACRONYMS = new Set(['auc', 'ks', 'f1']);

function metricLabel(metric: string): string {
  const words = metric.split('_').map((word) => (ACRONYMS.has(word) ? word.toUpperCase() : word));
  const label = words.join(' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatValue(value: number): string {
  return Number.isInteger(value) ? value.toLocaleString() : value.toFixed(3);
}

const KpiTileGrid = styled('div', ({ $theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: $theme.sizing.scale500,
}));

const KpiTile = styled('div', ({ $theme }) => ({
  padding: $theme.sizing.scale600,
  backgroundColor: $theme.colors.backgroundPrimary,
  borderRadius: $theme.borders.radius400,
  boxShadow: $theme.lighting.shadow500,
}));

const KpiValue = styled('div', ({ $theme }) => ({
  ...$theme.typography.HeadingMedium,
  color: $theme.colors.contentPrimary,
}));

const FigureGrid = styled('div', ({ $theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
  gap: $theme.sizing.scale600,
}));

const FigurePanel = styled('div', ({ $theme }) => ({
  padding: $theme.sizing.scale500,
  backgroundColor: $theme.colors.backgroundPrimary,
  borderRadius: $theme.borders.radius500,
  boxShadow: $theme.lighting.shadow600,
  minWidth: 0,
}));

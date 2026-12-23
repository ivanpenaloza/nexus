import { styled } from 'baseui/styles';
import { LabelSmall, ParagraphSmall } from 'baseui/typography';

import { formatNumber } from './utils/report-chart-utils';
import { filterMatrices, getMatrixSegment } from './utils/report-filter-utils';

import type { ReportChartProps } from './types';

/** Confusion matrices at the selected threshold, one per selected segment. */
export function ReportConfusionMatrixChart({ chart, selection }: ReportChartProps) {
  const matrices = filterMatrices(chart, selection);

  if (matrices.length === 0) {
    return <ParagraphSmall>No confusion matrix for this selection.</ParagraphSmall>;
  }

  return (
    <MatrixRow>
      {matrices.map((matrix, index) => {
        const segment = getMatrixSegment(matrix);
        const cells = (matrix.matrixRows ?? []).flatMap((row) => row.cells ?? []);
        return (
          <figure key={`${segment ?? ''}-${matrix.name ?? index}`} style={{ margin: 0 }}>
            <LabelSmall as="figcaption" marginBottom="scale200">
              {[segment, matrix.name].filter(Boolean).join(', ')}
            </LabelSmall>
            <MatrixGrid>
              {cells.map((cell, cellIndex) => (
                <MatrixCell key={cell.strValue ?? cellIndex}>
                  <LabelSmall color="contentSecondary">{cell.strValue}</LabelSmall>
                  <MatrixCount>{formatNumber(cell.number ?? 0)}</MatrixCount>
                </MatrixCell>
              ))}
            </MatrixGrid>
          </figure>
        );
      })}
    </MatrixRow>
  );
}

const MatrixRow = styled('div', ({ $theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  gap: $theme.sizing.scale800,
}));

const MatrixGrid = styled('div', ({ $theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(96px, 1fr))',
  gap: $theme.sizing.scale100,
}));

const MatrixCell = styled('div', ({ $theme }) => ({
  padding: $theme.sizing.scale500,
  backgroundColor: $theme.colors.backgroundSecondary,
  borderRadius: $theme.borders.radius300,
}));

const MatrixCount = styled('div', ({ $theme }) => ({
  ...$theme.typography.HeadingSmall,
  color: $theme.colors.contentPrimary,
}));

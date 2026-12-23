import { useMemo, useState } from 'react';
import { styled } from 'baseui/styles';
import { HeadingXSmall, ParagraphSmall } from 'baseui/typography';

import { CHART_TYPE } from './constants';
import { ReportChart } from './report-chart';
import { ReportFilterChart } from './report-filter-chart';
import { getInitialSelection } from './utils/report-filter-utils';

import type { ReportChart as ReportChartData } from './types';

/**
 * Every chart of an evaluation report, in the order the report lists them. Charts marked inline
 * share a row at their stated width; the report's filters apply to the charts that name them.
 */
export function ReportCharts({ charts }: { charts: ReportChartData[] }) {
  const initial = useMemo(() => getInitialSelection(charts), [charts]);
  const [selection, handleSelectionChange] = useState(initial);

  return (
    <ChartFlow>
      {charts.map((chart, index) => {
        const inline = chart.chartLayoutSpec?.isInline ? chart.chartLayoutSpec.width : undefined;
        const key = `${chart.sectionId ?? chart.title ?? ''}-${index}`;
        if (chart.chartType === CHART_TYPE.FILTER) {
          return (
            <FilterPanel key={key}>
              <ReportFilterChart
                chart={chart}
                selection={selection}
                onChange={handleSelectionChange}
              />
            </FilterPanel>
          );
        }
        return (
          <ChartPanel key={key} $width={inline} aria-label={chart.title}>
            <HeadingXSmall as="h2" marginTop="0" marginBottom="scale200">
              {chart.title}
            </HeadingXSmall>
            {chart.description && (
              <ParagraphSmall marginTop="0" color="contentSecondary">
                {chart.description}
              </ParagraphSmall>
            )}
            <ReportChart chart={chart} selection={selection} />
          </ChartPanel>
        );
      })}
    </ChartFlow>
  );
}

const ChartFlow = styled('div', ({ $theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  gap: $theme.sizing.scale600,
  paddingBlock: $theme.sizing.scale600,
}));

const ChartPanel = styled<'section', { $width?: string }>('section', ({ $theme, $width }) => ({
  boxSizing: 'border-box',
  // An inline chart takes its share of the row, less its share of the gap; others take a full row.
  flex: $width ? `1 1 calc(${$width} - ${$theme.sizing.scale600})` : '1 1 100%',
  minWidth: $width ? '320px' : 0,
  padding: $theme.sizing.scale600,
  backgroundColor: $theme.colors.backgroundPrimary,
  border: `1px solid ${$theme.colors.borderOpaque}`,
  borderRadius: $theme.borders.radius400,
}));

// A filter takes a whole row, so the charts after it can still pair up side by side.
const FilterPanel = styled('div', ({ $theme }) => ({
  boxSizing: 'border-box',
  flex: '1 1 100%',
  paddingInline: $theme.sizing.scale300,
  paddingRight: 'max(0px, calc(100% - 480px))',
}));

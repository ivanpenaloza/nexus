import { ParagraphSmall } from 'baseui/typography';

import { CHART_TYPE } from './constants';
import { ReportConfusionMatrixChart } from './report-confusion-matrix-chart';
import { ReportMapChart } from './report-map-chart';
import { ReportSeriesChart } from './report-series-chart';
import { ReportTableChart } from './report-table-chart';
import { formatCell, isMapChart } from './utils/report-chart-utils';

import type { ReportChartProps } from './types';

/** Picks the renderer for one chart of a report. */
export function ReportChart(props: ReportChartProps) {
  const { chart } = props;
  switch (chart.chartType) {
    case CHART_TYPE.TABLE:
      return <ReportTableChart {...props} />;
    case CHART_TYPE.LINE:
    case CHART_TYPE.BAR:
      return <ReportSeriesChart {...props} />;
    case CHART_TYPE.POINT:
      return isMapChart(chart) ? <ReportMapChart {...props} /> : <ReportSeriesChart {...props} />;
    case CHART_TYPE.CONFUSION_MATRIX:
      return <ReportConfusionMatrixChart {...props} />;
    case CHART_TYPE.SCALAR:
      return <ParagraphSmall>{formatCell(chart.scalar?.cellValue)}</ParagraphSmall>;
    case CHART_TYPE.RICH_TEXT:
      return <ParagraphSmall>{chart.richText?.text}</ParagraphSmall>;
    case CHART_TYPE.IMAGE:
      return <img src={chart.image?.src} alt={chart.image?.description ?? chart.title ?? ''} />;
    default:
      return <ParagraphSmall>This chart type cannot be shown yet.</ParagraphSmall>;
  }
}

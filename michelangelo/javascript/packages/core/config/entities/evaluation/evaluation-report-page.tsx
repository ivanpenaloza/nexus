import { Skeleton } from 'baseui/skeleton';
import { ParagraphMedium } from 'baseui/typography';

import { ReportCharts } from '#core/components/report-charts/report-charts';

import type { EvaluationReportRecord } from './types';

export function EvaluationReportPage({ data, isLoading }: { data?: object; isLoading: boolean }) {
  // cast: custom detail pages receive the entity as a plain object; narrowing to the
  // expected proto shape for property access; see #1425
  const report = data as EvaluationReportRecord | undefined;
  const charts = report?.spec?.charts ?? [];

  if (isLoading) return <Skeleton rows={6} animation />;
  if (charts.length === 0) {
    return <ParagraphMedium>This evaluation report has no charts.</ParagraphMedium>;
  }
  return <ReportCharts charts={charts} />;
}

import { useStyletron } from 'baseui';

import { ReportChart } from '../charts/report-chart';
import { DataTable } from './data-table';
import { formatCount, formatKpi } from './format';
import { Section } from './layout';

import type { Report, ReportCheck, ReportSegment } from '../api/types';
import type { Column } from './data-table';

const OPERATOR_WORDS = { '>=': 'at least', '>': 'above', '<=': 'at most', '<': 'below' };
const FULL_WIDTH = ['map', 'table'];

/** Whether the KPIs met the limits of the model. */
export function ReportChecks({ report: { checks, kpis } }: { report: Report }) {
  if (!checks.length) return null;
  const find = (name: string) => kpis.find((k) => k.name === name);
  const columns: Column<ReportCheck>[] = [
    { header: 'KPI', cell: (c) => find(c.kpi)?.label ?? c.kpi },
    {
      header: 'Must be',
      cell: (c) => `${OPERATOR_WORDS[c.operator]} ${formatKpi(c.threshold, find(c.kpi)?.unit)}`,
    },
    { header: 'Is', cell: (c) => formatKpi(c.value, find(c.kpi)?.unit), align: 'right' },
    { header: 'Result', cell: (c) => (c.passed ? '✓ Met' : '✗ Missed'), narrow: true },
  ];
  return (
    <Section title="Thresholds">
      <DataTable
        caption="Thresholds"
        columns={columns}
        rows={checks}
        rowKey={(c) => `${c.kpi}${c.operator}${c.threshold}`}
      />
    </Section>
  );
}

export function ReportSegments({ report: { segments, kpis } }: { report: Report }) {
  if (!segments.length) return null;
  const columns: Column<ReportSegment>[] = [
    { header: 'Segment', cell: (s) => `${s.column}: ${s.value}` },
    { header: 'Records', cell: (s) => formatCount(s.rows), align: 'right' },
    ...kpis.map((kpi) => ({
      header: kpi.label,
      cell: (s: ReportSegment) => formatKpi(s.kpis[kpi.name], kpi.unit),
      align: 'right' as const,
    })),
  ];
  return (
    <Section title="By segment" lead="The same KPIs for each value of the chosen columns.">
      <DataTable
        caption="KPIs by segment"
        columns={columns}
        rows={segments}
        rowKey={(s) => `${s.column}:${s.value}`}
      />
    </Section>
  );
}

export function ReportCharts({ report }: { report: Report }) {
  const [css, theme] = useStyletron();
  return (
    <Section title="Charts">
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: theme.sizing.scale600,
          '@media (max-width: 900px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
        })}
      >
        {report.charts.map((chart) => (
          <div
            key={`${chart.graphic}-${chart.title}`}
            className={css({
              gridColumn: FULL_WIDTH.includes(chart.type) ? '1 / -1' : undefined,
            })}
          >
            <ReportChart chart={chart} />
          </div>
        ))}
      </div>
    </Section>
  );
}

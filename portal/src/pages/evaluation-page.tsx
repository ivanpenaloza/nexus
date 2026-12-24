import { useStyletron } from 'baseui';
import { Notification } from 'baseui/notification';
import { LabelSmall, ParagraphSmall } from 'baseui/typography';
import { useParams } from 'react-router-dom';

import { useEvaluation, useProject } from '../api/hooks';
import { ReportChart } from '../charts/report-chart';
import { DataTable } from '../components/data-table';
import { formatCount, formatDate, formatKpi, formatPeriod } from '../components/format';
import { Loaded, Loading, PageHeader, Panel, Section } from '../components/layout';
import { StatusTag } from '../components/tags';
import { TextLink } from '../components/text-link';
import { Trail } from '../shell/trail';
import { useProjectKey } from './use-project-key';

import type { EvaluationDetail, Report, ReportCheck, ReportKpi, ReportSegment } from '../api/types';
import type { Column } from '../components/data-table';

const OPERATOR_WORDS = { '>=': 'at least', '>': 'above', '<=': 'at most', '<': 'below' };
const FULL_WIDTH = ['map', 'table'];

export function EvaluationPage() {
  const projectKey = useProjectKey();
  const { id = '' } = useParams();
  const project = useProject(projectKey);
  const evaluation = useEvaluation(projectKey, Number(id));

  return (
    <>
      <Trail
        steps={[
          { label: 'Projects', to: '/' },
          { label: project.data?.name ?? projectKey, to: `/p/${projectKey}?tab=evaluations` },
          { label: evaluation.data?.name ?? 'Evaluation' },
        ]}
      />
      <Loaded query={evaluation}>
        {(loaded) => (
          <>
            <PageHeader
              title={loaded.name}
              lead={
                <>
                  <TextLink to={`/p/${projectKey}/models/${loaded.model}`}>
                    {loaded.model_name}
                  </TextLink>
                  {loaded.version ? ` v${loaded.version}` : ''} on {loaded.filename}, started by{' '}
                  {loaded.created_by} on {formatDate(loaded.created_at)}.{recordsPeriod(loaded)}
                </>
              }
              actions={<StatusTag status={loaded.status} />}
            />
            <Outcome evaluation={loaded} />
          </>
        )}
      </Loaded>
    </>
  );
}

function recordsPeriod({ data_from: from, data_to: to }: EvaluationDetail): string {
  if (from && to) return ` Records from ${formatPeriod(from, to)}.`;
  if (from) return ` Records from ${formatPeriod(from, from)}.`;
  return to ? ` Records up to ${formatPeriod(to, to)}.` : '';
}

function Outcome({ evaluation }: { evaluation: EvaluationDetail }) {
  if (evaluation.status === 'failed') {
    return (
      <Notification kind="negative" overrides={{ Body: { style: { width: 'auto' } } }}>
        This evaluation could not be completed: {evaluation.error}
      </Notification>
    );
  }
  if (!evaluation.report) {
    return (
      <>
        <Loading />
        <ParagraphSmall color="contentSecondary" $style={{ textAlign: 'center' }}>
          The evaluation is running. This page updates by itself.
        </ParagraphSmall>
      </>
    );
  }
  return <ReportView report={evaluation.report} />;
}

function ReportView({ report }: { report: Report }) {
  const [css, theme] = useStyletron();
  const dropped =
    report.rows_dropped > 0
      ? ` ${formatCount(report.rows_dropped)} rows without a prediction or a target were left out.`
      : '';
  return (
    <>
      <Section title="KPIs" lead={`Computed over ${formatCount(report.rows)} records.${dropped}`}>
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
            gap: theme.sizing.scale500,
          })}
        >
          {report.kpis.map((kpi) => (
            <KpiTile key={kpi.name} kpi={kpi} />
          ))}
        </div>
      </Section>

      {report.checks.length > 0 && (
        <Section title="Thresholds">
          <Checks checks={report.checks} kpis={report.kpis} />
        </Section>
      )}

      {report.segments.length > 0 && (
        <Section title="By segment" lead="The same KPIs for each value of the chosen columns.">
          <Segments segments={report.segments} kpis={report.kpis} />
        </Section>
      )}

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
    </>
  );
}

function KpiTile({ kpi }: { kpi: ReportKpi }) {
  const [css, theme] = useStyletron();
  return (
    <Panel>
      <LabelSmall color="contentSecondary">{kpi.label}</LabelSmall>
      <div
        className={css({
          ...theme.typography.HeadingLarge,
          fontVariantNumeric: 'tabular-nums',
          marginTop: theme.sizing.scale100,
        })}
      >
        {formatKpi(kpi.value, kpi.unit)}
      </div>
      <ParagraphSmall color="contentSecondary" marginTop="scale200" marginBottom={0}>
        {kpi.description}
        {kpi.value === null ? ' It could not be computed on this data.' : ''}
      </ParagraphSmall>
    </Panel>
  );
}

function Checks({ checks, kpis }: { checks: ReportCheck[]; kpis: ReportKpi[] }) {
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
    <DataTable
      caption="Thresholds"
      columns={columns}
      rows={checks}
      rowKey={(c) => `${c.kpi}${c.operator}${c.threshold}`}
    />
  );
}

function Segments({ segments, kpis }: { segments: ReportSegment[]; kpis: ReportKpi[] }) {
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
    <DataTable
      caption="KPIs by segment"
      columns={columns}
      rows={segments}
      rowKey={(s) => `${s.column}:${s.value}`}
    />
  );
}

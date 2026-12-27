import { useStyletron } from 'baseui';
import { Notification } from 'baseui/notification';
import { LabelSmall, ParagraphSmall } from 'baseui/typography';
import { useParams } from 'react-router-dom';

import { useEvaluation, useProject } from '../api/hooks';
import { formatCount, formatDate, formatKpi, formatPeriod } from '../components/format';
import { Loaded, Loading, PageHeader, Panel, Section } from '../components/layout';
import { ReportCharts, ReportChecks, ReportSegments } from '../components/report-sections';
import { StatusTag } from '../components/tags';
import { TextLink } from '../components/text-link';
import { PrintButton } from '../print/print-button';
import { ShareButton } from '../sharing/share-button';
import { Trail } from '../shell/trail';
import { useProjectKey } from './use-project-key';

import type { EvaluationDetail, Report, ReportKpi } from '../api/types';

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
                  {loaded.version ? ` v${loaded.version}` : ''} on {loaded.filename}, started{' '}
                  {loaded.created_by && `by ${loaded.created_by} `}on{' '}
                  {formatDate(loaded.created_at)}.{recordsPeriod(loaded)}
                </>
              }
              actions={
                <>
                  <StatusTag status={loaded.status} />
                  {loaded.report && <PrintButton />}
                  {loaded.report && (
                    <ShareButton
                      project={project.data}
                      what={{
                        kind: 'evaluation',
                        id: loaded.id,
                        name: loaded.name,
                        about:
                          loaded.model_name + (loaded.version ? `, version ${loaded.version}` : ''),
                      }}
                    />
                  )}
                </>
              }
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
        {`This evaluation could not be completed${evaluation.error ? `: ${evaluation.error}` : '.'}`}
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

      <ReportChecks report={report} />
      <ReportSegments report={report} />
      <ReportCharts report={report} />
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

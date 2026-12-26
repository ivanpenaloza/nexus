import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Modal } from 'baseui/modal';

import { formatKpi } from '../components/format';
import { Section } from '../components/layout';
import { ReportCharts, ReportChecks, ReportSegments } from '../components/report-sections';
import { TestData, TrainingData } from './run-data';
import { ColorMark } from './version-table';

import type { ReactNode } from 'react';
import type { ReportKpi } from '../api/types';
import type { Run } from './runs';

/** The report of one evaluation, on top of the comparison it belongs to. */
export function ReportDialog(props: {
  projectKey: string;
  run: Run;
  /** The one that the button beside Close opens. */
  next: Run;
  onOpen: (id: number) => void;
  onClose: () => void;
}) {
  const [css, theme] = useStyletron();
  const { projectKey, run, next } = props;
  const side = theme.sizing.scale800;
  return (
    <Modal
      isOpen
      // Close is in the header, which stays in view however long the report is.
      closeable
      onClose={props.onClose}
      overrides={{
        Dialog: {
          props: { 'aria-label': `Report: ${run.label}` },
          style: {
            width: 'min(1120px, 94vw)',
            maxHeight: 'calc(100vh - 64px)',
            overflowY: 'auto',
            color: theme.colors.contentPrimary,
          },
        },
        Close: { component: () => null },
      }}
    >
      <header
        className={css({
          position: 'sticky',
          top: 0,
          zIndex: 1,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.sizing.scale500,
          padding: `${theme.sizing.scale600} ${side}`,
          borderBottom: `1px solid ${theme.colors.borderOpaque}`,
          backgroundColor: theme.colors.backgroundPrimary,
        })}
      >
        <h2
          className={css({
            ...theme.typography.HeadingXSmall,
            display: 'flex',
            alignItems: 'center',
            gap: theme.sizing.scale400,
            margin: 0,
          })}
        >
          <ColorMark color={run.color} />
          {run.label}
        </h2>
        <div className={css({ display: 'flex', flexWrap: 'wrap', gap: theme.sizing.scale300 })}>
          <Button kind="secondary" size="compact" onClick={() => props.onOpen(next.id)}>
            See {next.label}
          </Button>
          <Button size="compact" onClick={props.onClose}>
            Close
          </Button>
        </div>
      </header>
      <div className={css({ padding: `${theme.sizing.scale700} ${side} ${side}` })}>
        <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '16px 64px' })}>
          <Fact label="Training data">
            <TrainingData projectKey={projectKey} run={run} />
          </Fact>
          <Fact label="Test data">
            <TestData run={run} />
          </Fact>
        </div>
        <Section title="KPIs">
          <KpiList kpis={run.report.kpis} />
        </Section>
        {/* Another report starts with its own charts, not with those of the last one. */}
        <ReportCharts key={run.id} report={run.report} />
        <ReportChecks report={run.report} />
        <ReportSegments report={run.report} />
      </div>
    </Modal>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <div className={css(theme.typography.ParagraphSmall)}>
      <div className={css({ color: theme.colors.contentSecondary })}>{label}</div>
      {children}
    </div>
  );
}

function KpiList({ kpis }: { kpis: ReportKpi[] }) {
  const [css, theme] = useStyletron();
  return (
    <dl
      className={css({
        ...theme.typography.ParagraphSmall,
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(min(200px, 100%), 1fr))',
        columnGap: theme.sizing.scale800,
        margin: 0,
      })}
    >
      {kpis.map((kpi) => (
        <div
          key={kpi.name}
          title={kpi.description}
          className={css({
            display: 'flex',
            justifyContent: 'space-between',
            gap: theme.sizing.scale400,
            padding: `${theme.sizing.scale300} 0`,
            borderBottom: `1px solid ${theme.colors.borderOpaque}`,
          })}
        >
          <dt>{kpi.label}</dt>
          <dd className={css({ margin: 0, fontWeight: 700, fontVariantNumeric: 'tabular-nums' })}>
            {formatKpi(kpi.value, kpi.unit)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

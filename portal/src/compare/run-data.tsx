import { useStyletron } from 'baseui';

import { useTrainingRuns } from '../api/hooks';
import { formatCount, formatPeriod } from '../components/format';

import type { ReactNode } from 'react';
import type { EvaluationDetail, TrainingRun } from '../api/types';
import type { Run } from './runs';

/** The settings in which training code says how many records it learned from. */
const RECORD_SETTINGS = ['records', 'customers'];
const DAYS = /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/;

/** The records a version learned from, as its training run says it. */
export function TrainingData({ projectKey, run }: { projectKey: string; run: Run }) {
  const { model, version } = run.evaluation;
  const training = useTrainingRuns(projectKey, model);
  if (training.isPending) return <Amount>Loading…</Amount>;
  if (training.error) return <Amount>Not available now</Amount>;
  const trained = training.data.runs.find((r) => version !== null && r.version === version);
  const { records, period } = learnedFrom(trained);
  if (records === undefined && !period) return <Amount>Not recorded</Amount>;
  return <Amount records={records}>{period}</Amount>;
}

/** The records it was measured on, which it had not seen before. */
export function TestData({ run }: { run: Run }) {
  return <Amount records={run.report.rows}>{measuredOn(run.evaluation)}</Amount>;
}

function learnedFrom(trained: TrainingRun | undefined): { records?: number; period?: string } {
  if (!trained) return {};
  const records = RECORD_SETTINGS.map((name) => trained.settings[name]).find(
    (value) => typeof value === 'number'
  );
  const period = trained.settings.trained_on;
  const [, from, to] = DAYS.exec(String(period)) ?? [];
  return {
    records,
    period: from ? formatPeriod(from, to) : period === undefined ? undefined : String(period),
  };
}

function measuredOn({ data_from, data_to, filename }: EvaluationDetail): string {
  const from = data_from ?? data_to;
  const to = data_to ?? data_from;
  return from && to ? formatPeriod(from, to) : filename;
}

function Amount({ records, children }: { records?: number; children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <>
      {records !== undefined && (
        <strong className={css({ display: 'block', whiteSpace: 'nowrap' })}>
          {formatCount(records)} records
        </strong>
      )}
      <span className={css({ color: theme.colors.contentSecondary })}>{children}</span>
    </>
  );
}

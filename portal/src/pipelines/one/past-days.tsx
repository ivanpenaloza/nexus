import { useState } from 'react';
import { useStyletron } from 'baseui';

import { Loaded } from '../../components/layout';
import { TextLink } from '../../components/text-link';
import { usePastJobs, useSetPastJob } from '../hooks';
import { INK, LINE, Question } from '../parts';
import { controlPath } from '../paths';
import { ActionButton, ActionLink, Lead, Note, PADDING } from './ui';
import { counted, daysWords, dayWords, listed, whenWords } from './words';

import type { PastJob, PastWhich, PipelineDetail, RunRow } from '../types';

const WHICH: Record<PastWhich, string> = {
  empty: 'only days without a run',
  failed: 'also days that failed',
  all: 'every day',
};
const STATES: Record<PastJob['state'], string> = {
  running: 'Running',
  paused: 'Paused',
  stopped: 'Stopped',
  finished: 'Finished',
};

/** Days of the runs that are shown, in which none finished and none is going. */
export function daysWithoutGoodRun(runs: RunRow[]): string[] {
  const good = new Set(
    runs
      .filter((run) => !['failed', 'missed', 'stopped'].includes(run.state))
      .map((run) => run.as_of)
  );
  return [...new Set(runs.map((run) => run.as_of))].filter((day) => !good.has(day)).sort();
}

/** Many days asked for together, as a backfill in Airflow. */
export function PastDaysTab({ pipeline, runs }: { pipeline: PipelineDetail; runs: RunRow[] }) {
  const [css] = useStyletron();
  const jobs = usePastJobs();
  const days = daysWithoutGoodRun(runs);
  const canChange = pipeline.role !== 'viewer';
  return (
    <>
      <Lead>
        {!runs.length
          ? 'It has not run yet.'
          : days.length
            ? `${counted(days.length, 'day has', 'days have')} no finished run: ${listed(
                days.slice(-6).map(dayWords)
              )}${days.length > 6 ? ', and earlier ones' : ''}.`
            : 'Every day with a run has one that finished.'}
      </Lead>
      <Loaded query={jobs}>
        {(all) =>
          all
            .filter((job) => job.project === pipeline.project && job.pipeline === pipeline.key)
            .map((job) => (
              <Job key={job.id} job={job} zone={pipeline.timezone} canChange={canChange} />
            ))
        }
      </Loaded>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '10px 18px',
          borderTop: `1px solid ${LINE}`,
          padding: `14px ${PADDING}px 4px`,
          fontSize: '14px',
        })}
      >
        {canChange && (
          <ActionLink
            isSmall
            to={controlPath(pipeline.project, pipeline.key, { do: 'past' })}
            why={pipeline.engine.state === 'off' ? 'This installation has no Airflow.' : undefined}
          >
            Run past days
          </ActionLink>
        )}
        <TextLink to="/schedules">See them in the schedule</TextLink>
      </div>
      <Note>Like a backfill in Airflow, but the runs you already have are kept.</Note>
    </>
  );
}

function Job({ job, zone, canChange }: { job: PastJob; zone: string; canChange: boolean }) {
  const [css] = useStyletron();
  const [isAsking, setIsAsking] = useState(false);
  const set = useSetPastJob();
  const isOpen = job.state === 'running' || job.state === 'paused';
  const change = (state: 'running' | 'paused') => set.mutate({ id: job.id, state });
  const days = daysWords(job.first, job.last);
  const ended = job.done + job.failed;
  const share = (count: number) => `${job.total ? (count / job.total) * 100 : 0}%`;
  return (
    <section
      aria-label={`Past days, ${days}`}
      className={css({
        display: 'grid',
        gap: '8px',
        borderTop: `1px solid ${LINE}`,
        padding: `12px ${PADDING}px 14px`,
        fontSize: '14px',
        lineHeight: '20px',
        color: INK.soft,
      })}
    >
      <div className={css({ display: 'flex', justifyContent: 'space-between', gap: '12px' })}>
        <strong className={css({ color: INK.strong, fontSize: '15px' })}>{days}</strong>
        <span>{STATES[job.state]}</span>
      </div>
      <div
        role="progressbar"
        aria-label={`${job.done} of ${job.total} days finished`}
        aria-valuemin={0}
        aria-valuemax={job.total}
        aria-valuenow={ended}
        className={css({
          display: 'flex',
          height: '8px',
          borderRadius: '4px',
          overflow: 'hidden',
          backgroundColor: LINE,
        })}
      >
        <span style={{ width: share(job.done), background: '#00707F' }} />
        <span style={{ width: share(job.failed), background: '#A3003A' }} />
      </div>
      <span>
        {job.done} of {counted(job.total, 'day')} finished
        {job.failed > 0 && `, ${job.failed} failed`}. Asked for by {job.created_by}{' '}
        {whenWords(job.created_at, zone)}, {WHICH[job.which]}.
      </span>
      {canChange && isOpen && (
        <div className={css({ display: 'flex', gap: '8px' })}>
          <ActionButton
            isSmall
            isBusy={set.isPending}
            onClick={() => change(job.state === 'running' ? 'paused' : 'running')}
          >
            {job.state === 'running' ? 'Pause' : 'Go on'}
          </ActionButton>
          <ActionButton isSmall isBusy={set.isPending} onClick={() => setIsAsking(true)}>
            Stop
          </ActionButton>
        </div>
      )}
      {set.error && !isAsking && (
        <span role="alert" className={css({ color: '#8A0031' })}>
          {set.error.message}
        </span>
      )}
      {isAsking && (
        <Question
          title="Stop these past days?"
          confirm="Stop"
          isSaving={set.isPending}
          error={set.error}
          onConfirm={() =>
            set.mutate({ id: job.id, state: 'stopped' }, { onSuccess: () => setIsAsking(false) })
          }
          onClose={() => setIsAsking(false)}
        >
          The days that have not started will not run. The runs that finished are kept.
        </Question>
      )}
    </section>
  );
}

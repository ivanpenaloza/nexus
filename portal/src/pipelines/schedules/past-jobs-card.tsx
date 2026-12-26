import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { useSetPastJob } from '../hooks';
import { Card, INK, Question } from '../parts';
import { pipelinePath } from '../paths';
import { dayAndClock, shortDay } from '../time';
import { CardTitle, NameLink } from './bits';
import { CARD_ROW, LEAD } from './missed-card';

import type { PastJob } from '../types';

const WHICH: Record<PastJob['which'], string> = {
  empty: 'Only days without a run',
  failed: 'Also days that failed',
  all: 'Every day',
};
const ONE_DAY_MS = 86_400_000;
const isActive = (job: PastJob) => job.state === 'running' || job.state === 'paused';

/** Many past days that were asked for together, and how far they are. */
export function PastJobsCard(props: {
  jobs: PastJob[];
  now: string;
  canChange: (job: PastJob) => boolean;
  whyOff: string | undefined;
}) {
  const [css] = useStyletron();
  // What has ended stays a day, so that people find how it went.
  const shown = props.jobs.filter(
    (job) => isActive(job) || Date.parse(props.now) - Date.parse(job.created_at) < ONE_DAY_MS
  );
  if (!shown.length) return null;
  const active = shown.filter(isActive);
  const [done, total] = [
    active.reduce((sum, job) => sum + job.done, 0),
    active.reduce((sum, job) => sum + job.total, 0),
  ];
  const isRunning = active.some((job) => job.state === 'running');
  return (
    <Card label="Past days">
      <div className={css({ padding: '14px 20px' })}>
        <CardTitle isLive>
          {active.length
            ? `${isRunning ? 'Running past days' : 'Past days, paused'}, ${done} of ${total} finished`
            : 'Past days that ended'}
        </CardTitle>
        <p className={css(LEAD)}>
          One new run for each day. Like a backfill in Airflow, but the runs you already have are
          kept.
        </p>
      </div>
      {shown.map((job) => (
        <JobRow
          key={job.id}
          job={job}
          now={props.now}
          canChange={props.canChange(job)}
          whyOff={props.whyOff}
        />
      ))}
    </Card>
  );
}

function howFar(job: PastJob): string {
  const start = { running: '', paused: 'Paused. ', stopped: 'Stopped. ', finished: '' }[job.state];
  const failed = job.failed ? `, ${job.failed} failed` : '';
  return `${start}${job.done} of ${job.total} finished${failed}.`;
}

function JobRow(props: {
  job: PastJob;
  now: string;
  canChange: boolean;
  whyOff: string | undefined;
}) {
  const [css] = useStyletron();
  const { job } = props;
  const set = useSetPastJob();
  const [isAsking, setIsAsking] = useState(false);
  const days =
    job.first === job.last
      ? shortDay(job.first)
      : `${shortDay(job.first)} to ${shortDay(job.last)}`;
  const share = (count: number) => `${(count / Math.max(1, job.total)) * 100}%`;
  return (
    <div className={css(CARD_ROW)}>
      <span>
        <NameLink to={pipelinePath(job.project, job.pipeline)}>{job.pipeline_name}</NameLink>
        <span
          className={css({
            display: 'block',
            fontSize: '13px',
            lineHeight: '18px',
            color: INK.soft,
          })}
        >
          {WHICH[job.which]}, {days}. {job.created_by}, {dayAndClock(job.created_at, props.now)}
        </span>
      </span>
      <span
        role="progressbar"
        aria-label={`Past days of ${job.pipeline_name}`}
        aria-valuemin={0}
        aria-valuemax={job.total}
        aria-valuenow={job.done}
        className={css({
          display: 'flex',
          width: '180px',
          height: '10px',
          borderRadius: '5px',
          overflow: 'hidden',
          backgroundColor: '#DAE9EE',
        })}
      >
        <span style={{ width: share(job.done), backgroundColor: '#00707F' }} />
        <span style={{ width: share(job.failed), backgroundColor: '#A3003A' }} />
      </span>
      <span>
        {howFar(job)}
        {set.error && !isAsking && (
          <span role="alert" className={css({ display: 'block', color: '#8A0031' })}>
            {set.error.message}
          </span>
        )}
      </span>
      {props.canChange && isActive(job) && (
        <span className={css({ display: 'flex', gap: '8px' })}>
          {job.state === 'running' ? (
            <Button
              size="compact"
              kind="secondary"
              aria-label={`Pause the past days of ${job.pipeline_name}`}
              disabled={set.isPending}
              onClick={() => set.mutate({ id: job.id, state: 'paused' })}
            >
              Pause
            </Button>
          ) : (
            <Button
              size="compact"
              kind="secondary"
              aria-label={`Go on with the past days of ${job.pipeline_name}`}
              disabled={set.isPending || Boolean(props.whyOff)}
              onClick={() => set.mutate({ id: job.id, state: 'running' })}
            >
              Go on
            </Button>
          )}
          <Button
            size="compact"
            kind="secondary"
            aria-label={`Stop the past days of ${job.pipeline_name}`}
            disabled={set.isPending}
            onClick={() => setIsAsking(true)}
          >
            Stop
          </Button>
        </span>
      )}
      {isAsking && (
        <Question
          title={`Stop the past days of ${job.pipeline_name}?`}
          confirm="Stop"
          isSaving={set.isPending}
          error={set.error}
          onClose={() => setIsAsking(false)}
          onConfirm={() =>
            set.mutate({ id: job.id, state: 'stopped' }, { onSuccess: () => setIsAsking(false) })
          }
        >
          {job.done} of {job.total} days have finished, and their runs stay. The other days do not
          run. You can ask for them again.
        </Question>
      )}
    </div>
  );
}

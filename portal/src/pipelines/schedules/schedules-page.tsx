import { useMemo, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { EmptyState, Loaded, PageHeader, Problem } from '../../components/layout';
import { isUnfinished, usePastJobs, usePipelines, useSchedule } from '../hooks';
import { Card, EngineNotice, LINE, Segments } from '../parts';
import { controlPath } from '../paths';
import { addDays, clock, dayAndClock, dayOf, longDay } from '../time';
import { ArrowButton, CardTitle, PlainButton } from './bits';
import { idOf, rangeOf } from './day';
import { DayStrip } from './day-strip';
import { meetingsOf, plannedSpans, sayMeetings } from './meets';
import { missedOf } from './missed';
import { MissedCard } from './missed-card';
import { MonthCalendar } from './month-calendar';
import { PastJobsCard } from './past-jobs-card';
import { PastQuestion } from './past-question';
import { ScheduleTable } from './schedule-table';

import type { Pipeline, Pipelines } from '../types';

/** What runs when, what was missed, and the way to change it. Airflow: calendar and schedules. */
export function SchedulesPage() {
  const query = usePipelines();
  return (
    <Loaded query={query}>
      {(data) =>
        data.pipelines.length ? (
          <Schedules {...data} />
        ) : (
          <>
            <PageHeader title="Schedules" />
            <EngineNotice engine={data.engine} />
            <EmptyState title="No pipelines yet">
              When a project has a pipeline, its times and its runs are here.
            </EmptyState>
          </>
        )
      }
    </Loaded>
  );
}

const isDay = (text: string | null): text is string =>
  text !== null && /^\d{4}-\d{2}-\d{2}$/.test(text) && addDaysOrNull(text) === text;
function addDaysOrNull(text: string): string | null {
  return Number.isNaN(Date.parse(text)) ? null : addDays(text, 0);
}

function Schedules({ pipelines, now, engine }: Pipelines) {
  const [css] = useStyletron();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [isFullDay, setIsFullDay] = useState(false);
  const [isAsking, setIsAsking] = useState(false);

  const today = dayOf(now);
  const askedDay = params.get('day');
  const day = isDay(askedDay) ? askedDay : today;
  const askedMonth = params.get('month');
  const month = isDay(`${askedMonth}-01`) ? askedMonth! : day.slice(0, 7);
  const go = (next: { day: string; month?: string }) => {
    const wanted: Record<string, string> = {};
    if (next.day !== today) wanted.day = next.day;
    if (next.month && next.month !== next.day.slice(0, 7)) wanted.month = next.month;
    setParams(wanted, { replace: true });
  };

  const ofDay = useSchedule(...rangeOf(day.slice(0, 7)));
  const ofMonth = useSchedule(...rangeOf(month));
  const before = useSchedule(addDays(today, -30), today);
  const coming = useSchedule(today, addDays(today, 30));
  const jobs = usePastJobs();

  const missed = useMemo(
    () => (before.data ? missedOf(pipelines, before.data.items) : []),
    [pipelines, before.data]
  );
  const meetings = useMemo(
    () => coming.data && meetingsOf(plannedSpans(coming.data.items, pipelines)),
    [pipelines, coming.data]
  );

  const whyOff =
    engine.state === 'down' || engine.state === 'off' ? 'Airflow is not answering' : undefined;
  const mine = pipelines.filter((pipeline) => pipeline.role !== 'viewer');
  // Past days begin at the first run, so without one there are none.
  const withPast = mine.filter((pipeline) => pipeline.first_day !== null);
  const handlePast = () => {
    if (withPast.length > 1) setIsAsking(true);
    else navigate(controlPath(withPast[0].project, withPast[0].key, { do: 'past' }));
  };
  const nothingMissed = before.data && !missed.length;

  return (
    <>
      <PageHeader
        title="Schedules"
        lead={`${longDay(today)}, ${clock(now)}. ${sayGoing(pipelines, now)}${nothingMissed ? ' Nothing was missed in the last 30 days.' : ''} All times are Mexico City time.`}
        actions={
          withPast.length > 0 && (
            <Button kind="secondary" disabled={Boolean(whyOff)} onClick={handlePast}>
              Run past days
            </Button>
          )
        }
      />
      <EngineNotice engine={engine} />
      <div className={css({ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '20px' })}>
        {jobs.data && (
          <PastJobsCard
            jobs={jobs.data}
            now={now}
            whyOff={whyOff}
            canChange={(job) => mine.some((p) => idOf(p) === `${job.project}/${job.pipeline}`)}
          />
        )}
        <MissedCard missed={missed} whyOff={whyOff} />
        <Card label="Day and month">
          <div
            className={css({
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) 470px',
              '@media (max-width: 1160px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
            })}
          >
            <div className={css({ minWidth: 0 })}>
              <div
                className={css({
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '8px 4px',
                  padding: '13px 20px 9px',
                })}
              >
                <CardTitle isLive>
                  {day === today ? 'Today, ' : ''}
                  {longDay(day).replace(` ${today.slice(0, 4)}`, '')}
                </CardTitle>
                <span className={css({ display: 'inline-flex' })}>
                  <ArrowButton
                    label="Day before"
                    to="before"
                    onClick={() => go({ day: addDays(day, -1) })}
                  />
                  <ArrowButton
                    label="Day after"
                    to="after"
                    onClick={() => go({ day: addDays(day, 1) })}
                  />
                </span>
                {day !== today && (
                  <PlainButton onClick={() => go({ day: today })}>Back to today</PlainButton>
                )}
                <span className={css({ marginLeft: 'auto' })}>
                  <Segments
                    label="Hours shown"
                    options={[
                      { id: 'busy', label: 'Busy hours' },
                      { id: 'full', label: '24 hours' },
                    ]}
                    value={isFullDay ? 'full' : 'busy'}
                    onChange={(hours) => setIsFullDay(hours === 'full')}
                  />
                </span>
              </div>
              {ofDay.error && !ofDay.data ? (
                <div className={css({ padding: '0 20px 20px' })}>
                  <Problem error={ofDay.error} />
                </div>
              ) : (
                <DayStrip
                  day={day}
                  now={now}
                  pipelines={pipelines}
                  items={ofDay.data?.items ?? []}
                  meetings={meetings ?? []}
                  isFullDay={isFullDay}
                  isWaiting={!ofDay.data || ofDay.isPlaceholderData}
                />
              )}
            </div>
            <div
              className={css({
                minWidth: 0,
                borderLeft: `1px solid ${LINE}`,
                '@media (max-width: 1160px)': {
                  borderLeft: 0,
                  borderTop: `1px solid ${LINE}`,
                },
              })}
            >
              <MonthCalendar
                month={month}
                day={day}
                today={today}
                pipelines={pipelines}
                items={ofMonth.data?.items ?? []}
                isWaiting={!ofMonth.data || ofMonth.isPlaceholderData}
                onDay={(chosen) => go({ day: chosen })}
                onMonth={(shown) => go({ day, month: shown })}
              />
            </div>
          </div>
        </Card>
        <ScheduleTable
          pipelines={pipelines}
          now={now}
          whyOff={whyOff}
          meeting={meetings && sayMeetings(meetings, 31)}
        />
      </div>
      {isAsking && <PastQuestion pipelines={withPast} onClose={() => setIsAsking(false)} />}
    </>
  );
}

/** "One run is going, the next one starts tomorrow at 06:00." */
function sayGoing(pipelines: Pipeline[], now: string): string {
  const going = pipelines
    .flatMap((pipeline) => pipeline.recent)
    .filter((run) => isUnfinished(run.state)).length;
  const next = pipelines.flatMap((pipeline) => pipeline.next_runs).sort()[0];
  const runs =
    going === 0 ? 'No run is going' : going === 1 ? 'One run is going' : `${going} runs are going`;
  if (!next) return `${runs}, and no run is planned.`;
  const [day, time] = dayAndClock(next, now).split(', ');
  const when = /^To/.test(day) ? day.toLowerCase() : `on ${day}`;
  return `${runs}, the next one starts ${when} at ${time}.`;
}

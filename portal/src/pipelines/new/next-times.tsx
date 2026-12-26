import { useMemo } from 'react';
import { useStyletron } from 'baseui';

import { ApiError } from '../../api/client';
import { usePipelines, useSchedule } from '../hooks';
import { Mark, MARKS } from '../marks';
import { Code, INK, LINE } from '../parts';
import { idOf } from '../schedules/day';
import { meetingsOf, plannedSpans, spanOf } from '../schedules/meets';
import { addDays, clock, dayOf, longDay, shortDay } from '../time';

import type { UseQueryResult } from '@tanstack/react-query';
import type { Pipeline, ScheduleCheck } from '../types';

const NEW = 'new';

/** What the chosen time means: in words, the next days, and whether it meets another pipeline. */
export function NextTimes(props: {
  schedule: string;
  check: UseQueryResult<ScheduleCheck>;
  /** The pipeline whose time is changed; its old times do not count. */
  pipeline?: Pipeline;
}) {
  const [css] = useStyletron();
  const { check } = props;
  const box = css({
    margin: '0 0 16px',
    padding: '14px 16px',
    border: `1px solid ${LINE}`,
    borderRadius: '14px',
    fontSize: '14px',
    lineHeight: '20px',
    color: INK.strong,
  });
  if (check.error)
    return (
      <p role="alert" className={box} style={{ color: '#8A0031' }}>
        {check.error instanceof ApiError
          ? check.error.message
          : 'The next times could not be worked out. Try again in a moment.'}
      </p>
    );
  if (!check.data) return <p className={box}>Working out the next times</p>;
  const { text, next_runs: times } = check.data;
  return (
    <div className={box} style={{ opacity: check.isPlaceholderData ? 0.6 : 1 }}>
      <p role="status" className={css({ margin: 0 })}>
        <strong>{text}</strong>&ensp;<Code>{props.schedule}</Code>
      </p>
      {times.length ? (
        <>
          <p className={css({ margin: '10px 0 6px', color: INK.soft })}>Next runs with this time</p>
          <ul
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              gap: '6px',
              margin: 0,
              padding: 0,
              listStyle: 'none',
            })}
          >
            {times.map((time) => (
              <li
                key={time}
                className={css({
                  padding: '6px 11px',
                  border: `1px solid ${LINE}`,
                  borderRadius: '10px',
                  fontVariantNumeric: 'tabular-nums',
                })}
              >
                <span className={css({ display: 'block', fontSize: '13px', color: INK.soft })}>
                  {longDay(dayOf(time)).slice(0, 3)} {shortDay(dayOf(time))}
                </span>
                <strong>{clock(time)}</strong>
              </li>
            ))}
          </ul>
          <Meets times={times} pipeline={props.pipeline} />
        </>
      ) : (
        <p className={css({ margin: '8px 0 0', color: '#8A0031' })}>
          No date fits this, so it would never run.
        </p>
      )}
    </div>
  );
}

function Meets({ times, pipeline }: { times: string[]; pipeline?: Pipeline }) {
  const [css] = useStyletron();
  const list = usePipelines().data;
  const today = dayOf(list?.now ?? Date.now());
  const coming = useSchedule(today, addDays(today, 30)).data;
  const meeting = useMemo(() => {
    if (!list || !coming) return undefined;
    const own = pipeline && idOf(pipeline);
    const others = plannedSpans(coming.items, list.pipelines).filter(({ id }) => id !== own);
    const mine = times.map((time) => spanOf(NEW, '', time, pipeline?.usual_seconds ?? null));
    return (
      meetingsOf([...others, ...mine]).find(
        ({ first, second }) => first.id === NEW || second.id === NEW
      ) ?? null
    );
  }, [list, coming, times, pipeline]);
  if (!meeting) return null;
  const other = meeting.first.id === NEW ? meeting.second : meeting.first;
  return (
    <p
      className={css({
        display: 'flex',
        gap: '8px',
        margin: '10px 0 0',
        color: MARKS.warning.ink,
      })}
    >
      <span className={css({ paddingTop: '2px' })}>
        <Mark name="warning" />
      </span>
      {other.name} runs at the same time, {clock(other.from)} to about {clock(other.to)}. A block
      may have to wait for a place, and both can take longer.
    </p>
  );
}

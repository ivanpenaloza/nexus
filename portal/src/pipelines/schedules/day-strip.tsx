import { useStyletron } from 'baseui';

import { INK, LINE } from '../parts';
import { clock, dayOf } from '../time';
import { PHONE } from './bits';
import { busyHours, clockOf, idOf, minuteOn, rowsOf, ticksOf } from './day';
import { STRIP_ROW, StripRow, USUAL } from './strip-row';

import type { ReactNode } from 'react';
import type { Pipeline, ScheduleItem } from '../types';
import type { Meeting } from './meets';

/** The runs of one day, one row for each pipeline, on the same hours. */
export function DayStrip(props: {
  day: string;
  now: string;
  pipelines: Pipeline[];
  items: ScheduleItem[];
  meetings: Meeting[];
  isFullDay: boolean;
  /** The runs of this day are still being asked for. */
  isWaiting: boolean;
}) {
  const [css] = useStyletron();
  const { day, now } = props;
  const isToday = day === dayOf(now);
  const nowMinute = isToday ? minuteOn(day, now) : null;
  const rows = rowsOf(props.pipelines, props.isWaiting ? [] : props.items, day, now);
  const hours = props.isFullDay ? { from: 0, to: 1440 } : busyHours(rows, nowMinute);
  const at = (minute: number) => ((minute - hours.from) / (hours.to - hours.from)) * 100;
  const ticks = ticksOf(hours);
  const meetings = props.meetings
    .filter((meeting) => dayOf(meeting.from) === day)
    .map(({ from, to }) => ({
      from: minuteOn(day, new Date(from).toISOString()),
      to: minuteOn(day, new Date(to).toISOString()),
    }));

  return (
    <div role="group" aria-label="Runs of the day" aria-busy={props.isWaiting}>
      <div aria-hidden className={css({ ...STRIP_ROW, minHeight: '28px', borderTopWidth: 0 })}>
        <div
          className={css({
            position: 'relative',
            gridColumn: 3,
            [PHONE]: { gridColumn: '1 / -1', height: '24px' },
          })}
        >
          {ticks
            .filter((minute) => nowMinute === null || Math.abs(at(minute) - at(nowMinute)) > 17)
            .map((minute) => (
              <Tick key={minute} left={at(minute)}>
                {clockOf(minute)}
              </Tick>
            ))}
          {nowMinute !== null && (
            <Tick left={at(nowMinute)} isNow>
              Now {clock(now)}
            </Tick>
          )}
        </div>
      </div>
      {rows.map((row) => (
        <StripRow
          key={idOf(row.pipeline)}
          row={row}
          day={day}
          now={now}
          at={at}
          ticks={ticks}
          nowMinute={nowMinute}
          meetings={meetings}
          isWaiting={props.isWaiting}
        />
      ))}
      <Legend hasMeetings={meetings.length > 0} />
    </div>
  );
}

function Tick(props: { left: number; isNow?: boolean; children: ReactNode }) {
  const [css] = useStyletron();
  const move = props.left < 5 ? '0' : props.left > 95 ? '-100%' : '-50%';
  return (
    <span
      className={css({
        position: 'absolute',
        bottom: '4px',
        fontSize: '13px',
        lineHeight: '18px',
        whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums',
        fontWeight: props.isNow ? 700 : 400,
        color: props.isNow ? INK.strong : INK.faint,
      })}
      style={{ left: `${props.left}%`, transform: `translateX(${move})` }}
    >
      {props.children}
    </span>
  );
}

function Legend({ hasMeetings }: { hasMeetings: boolean }) {
  const [css] = useStyletron();
  const keys = [
    { word: 'Finished run', look: { backgroundColor: '#00707F' } },
    { word: 'Usually takes', look: { backgroundColor: USUAL } },
    {
      word: 'Time allowed',
      look: { backgroundColor: '#E3ECEF', boxShadow: `inset -2px 0 0 ${INK.strong}` },
    },
    ...(hasMeetings
      ? [{ word: 'Two pipelines at once', look: { backgroundColor: '#FBE3AE' } }]
      : []),
  ];
  return (
    <div
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px 20px',
        padding: '12px 20px 16px',
        fontSize: '13px',
        lineHeight: '18px',
        color: INK.soft,
        [PHONE]: { borderTop: `1px solid ${LINE}`, padding: '12px 16px 16px' },
      })}
    >
      {keys.map(({ word, look }) => (
        <span
          key={word}
          className={css({ display: 'inline-flex', alignItems: 'center', gap: '7px' })}
        >
          <span
            aria-hidden
            className={css({ width: '22px', height: '12px', borderRadius: '3px 0 0 3px', ...look })}
          />
          {word}
        </span>
      ))}
    </div>
  );
}

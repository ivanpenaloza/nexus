import { useEffect, useMemo, useRef, useState } from 'react';
import { useStyletron } from 'baseui';
import { Select } from 'baseui/select';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { Mark, MARKS } from '../marks';
import { INK, LINE } from '../parts';
import { addDays } from '../time';
import { ArrowButton, CardTitle, PHONE } from './bits';
import { idOf, idOfItem, moveMonth } from './day';
import { BAD, daysOf, wordOf } from './month';

import type { KeyboardEvent } from 'react';
import type { Pipeline, ScheduleItem } from '../types';
import type { CalendarDay, DayKind } from './month';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ALL = { id: '', label: 'All pipelines' };
const LEGEND: DayKind[] = ['finished', 'late', 'failed', 'missed', 'running', 'planned'];
const GRID = { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '4px' };

const markOf = (kind: DayKind) => (kind === 'planned' ? 'waiting' : kind);
const nameOf = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-15T12:00:00Z`)
  );
/** 0 for Monday. */
const weekday = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

/** The runs of a month, day by day. Choosing a day shows its hours. */
export function MonthCalendar(props: {
  month: string;
  day: string;
  today: string;
  pipelines: Pipeline[];
  items: ScheduleItem[];
  isWaiting: boolean;
  onDay: (day: string) => void;
  onMonth: (month: string) => void;
}) {
  const [css] = useStyletron();
  const { month, today, pipelines, items } = props;
  const [filter, setFilter] = useState('');
  const days = useMemo(() => {
    const shown = filter ? items.filter((item) => idOfItem(item) === filter) : items;
    return daysOf(month, shown, pipelines, filter !== '');
  }, [month, items, pipelines, filter]);
  const options = [ALL, ...pipelines.map((p) => ({ id: idOf(p), label: p.name }))];

  // Arrow keys move over the days, as in every calendar.
  const [focused, setFocused] = useState<string>();
  const grid = useRef<HTMLDivElement>(null);
  const shouldFocus = useRef(false);
  const reachable = [focused, props.day].find((day) => day?.startsWith(month)) ?? `${month}-01`;
  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
  }, [reachable]);

  const started = pipelines.flatMap((p) => p.first_day ?? []).sort()[0] ?? today;
  const earliest = started.slice(0, 7);
  const latest = moveMonth(today.slice(0, 7), 12);

  const handleKey = (event: KeyboardEvent, day: string) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -weekday(day),
      End: 6 - weekday(day),
    };
    if (!(event.key in steps)) return;
    event.preventDefault();
    const next = addDays(day, steps[event.key]);
    const to = next.slice(0, 7);
    if (to < earliest || to > latest || next === day) return;
    shouldFocus.current = true;
    setFocused(next);
    if (to !== month) props.onMonth(to);
  };

  return (
    <div
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '14px 16px 16px',
        [PHONE]: { padding: '14px 10px 16px' },
      })}
    >
      <div className={css({ display: 'flex', alignItems: 'center', gap: '2px' })}>
        <div className={css({ marginRight: 'auto' })}>
          <CardTitle isLive>{nameOf(month)}</CardTitle>
        </div>
        <ArrowButton
          label="Month before"
          to="before"
          disabled={month <= earliest}
          onClick={() => props.onMonth(moveMonth(month, -1))}
        />
        <ArrowButton
          label="Month after"
          to="after"
          disabled={month >= latest}
          onClick={() => props.onMonth(moveMonth(month, 1))}
        />
      </div>
      <Select
        aria-label="Pipeline shown in the month"
        size="compact"
        options={options}
        value={options.filter((option) => option.id === filter)}
        onChange={({ value }) => setFilter(String(value[0]?.id ?? ''))}
        clearable={false}
        searchable={false}
      />
      <div aria-hidden className={css(GRID)}>
        {WEEK.map((name) => (
          <span
            key={name}
            className={css({
              paddingLeft: '6px',
              fontSize: '13px',
              lineHeight: '16px',
              fontWeight: 600,
              color: INK.soft,
            })}
          >
            {name}
          </span>
        ))}
      </div>
      <div
        ref={grid}
        role="group"
        aria-label={`Days of ${nameOf(month)}`}
        aria-busy={props.isWaiting}
        className={css({ ...GRID, opacity: props.isWaiting ? 0.5 : 1 })}
      >
        {days.map((one, i) => (
          <DayCell
            key={one.day}
            one={one}
            column={i === 0 ? weekday(one.day) + 1 : undefined}
            isToday={one.day === today}
            isChosen={one.day === props.day}
            isReachable={one.day === reachable}
            onPick={() => {
              setFocused(one.day);
              props.onDay(one.day);
            }}
            onKeyDown={(event) => handleKey(event, one.day)}
          />
        ))}
      </div>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          gap: '4px 14px',
          fontSize: '13px',
          lineHeight: '18px',
          color: INK.soft,
        })}
      >
        {LEGEND.map((kind) => (
          <span
            key={kind}
            className={css({ display: 'inline-flex', alignItems: 'center', gap: '5px' })}
          >
            <Mark name={markOf(kind)} />
            {wordOf(kind)}
          </span>
        ))}
      </div>
    </div>
  );
}

function DayCell(props: {
  one: CalendarDay;
  /** Where the first day of the month stands in the week. */
  column: number | undefined;
  isToday: boolean;
  isChosen: boolean;
  isReachable: boolean;
  onPick: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}) {
  const [css] = useStyletron();
  const { kind, day, text, word, says } = props.one;
  const isBad = BAD.includes(kind);
  const isWhite = kind === null || kind === 'planned' || kind === 'missed';
  return (
    <button
      type="button"
      aria-pressed={props.isChosen}
      aria-label={says + (props.isToday ? '. Today' : '')}
      title={says}
      tabIndex={props.isReachable ? 0 : -1}
      onClick={props.onPick}
      onKeyDown={props.onKeyDown}
      style={{ gridColumnStart: props.column }}
      className={css({
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        minWidth: 0,
        minHeight: '52px',
        padding: '5px 1px 5px 5px',
        [PHONE]: { justifyContent: 'flex-start', paddingLeft: '4px' },
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor: kind === 'missed' ? '#A3003A' : isWhite ? LINE : 'transparent',
        borderRadius: '10px',
        backgroundColor: isWhite ? '#FFFFFF' : MARKS[kind].surface,
        fontFamily: 'inherit',
        fontSize: '13px',
        lineHeight: '18px',
        fontVariantNumeric: 'tabular-nums',
        textAlign: 'left',
        color: INK.strong,
        cursor: 'pointer',
        boxShadow: props.isChosen
          ? `0 0 0 2px #FFFFFF, 0 0 0 4px ${NEXUS_PALETTE.teal600}`
          : 'none',
        ':hover': props.isChosen ? {} : { boxShadow: '0 2px 10px rgba(0, 55, 70, 0.18)' },
        ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
      })}
    >
      <span
        className={css({
          fontSize: '14px',
          fontWeight: props.isToday ? 800 : 600,
          ...(props.isToday
            ? {
                alignSelf: 'flex-start',
                padding: '0 5px',
                marginLeft: '-3px',
                borderRadius: '999px',
                backgroundColor: NEXUS_PALETTE.teal800,
                color: '#FFFFFF',
              }
            : {}),
        })}
      >
        {Number(day.slice(8))}
      </span>
      {kind && (
        <span
          className={css({
            position: 'absolute',
            top: '7px',
            right: '4px',
            [PHONE]: { top: '27px', right: '2px' },
          })}
        >
          <Mark name={markOf(kind)} size={14} />
        </span>
      )}
      <span
        className={css({
          whiteSpace: 'nowrap',
          fontSize: isBad ? '12.5px' : '13px',
          fontWeight: isBad ? 700 : 400,
          letterSpacing: isBad ? '-0.03em' : 0,
          color: isBad && kind ? MARKS[markOf(kind)].ink : INK.soft,
        })}
      >
        {text}
        {word && (
          <span
            className={css({ [PHONE]: { display: isBad ? 'block' : 'none', fontSize: '11.5px' } })}
          >
            {' '}
            {word}
          </span>
        )}
      </span>
    </button>
  );
}

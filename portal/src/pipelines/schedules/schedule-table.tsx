import { useState } from 'react';
import { useStyletron } from 'baseui';

import { ChangeTimeDialog } from '../new/change-time-dialog';
import { Mark, MARKS } from '../marks';
import { Card, Code, INK, LINE, OnSwitch } from '../parts';
import { controlPath, pipelinePath } from '../paths';
import { clock, dayAndClock, dayOf, lasted, shortDay } from '../time';
import { ActionLink, CardTitle, NameLink, PHONE, PlainButton } from './bits';
import { idOf } from './day';

import type { ReactNode } from 'react';
import type { Pipeline } from '../types';

/** "then 26, 27, 28 Dec, 1 Jan" */
function thenDays(moments: string[]): string {
  const groups: { month: string; days: string[] }[] = [];
  for (const day of new Set(moments.map((moment) => dayOf(moment)))) {
    const [number, month] = shortDay(day).split(' ');
    const last = groups[groups.length - 1];
    if (last?.month === month) last.days.push(number);
    else groups.push({ month, days: [number] });
  }
  return groups.length
    ? `then ${groups.map((group) => `${group.days.join(', ')} ${group.month}`).join(', ')}`
    : '';
}

function nextRun(pipeline: Pipeline, now: string): [string, string] {
  const [next, ...others] = pipeline.next_runs;
  if (next) return [dayAndClock(next, now), thenDays(others)];
  if (pipeline.wanted === 'paused') return ['None', 'while it is paused'];
  if (pipeline.wanted === 'pausing') return ['None', 'it is pausing'];
  if (pipeline.starts_with) return ['None', 'it follows its data'];
  return ['None', pipeline.schedule ? '' : 'start it by hand'];
}

const byTimeOfDay = (a: Pipeline, b: Pipeline) => {
  const [first, second] = [a.next_runs[0], b.next_runs[0]];
  if (!first || !second) return Number(!first) - Number(!second);
  return clock(first).localeCompare(clock(second));
};

const AREAS = ['state', 'name', 'runs', 'by', 'usual', 'next', 'actions'] as const;
const paddingOf = (column: number) =>
  `9px ${column === AREAS.length - 1 ? 20 : 12}px 9px ${column === 0 ? 20 : 12}px`;
const HEADERS = ['State', 'Pipeline', 'Runs', 'Finish by', 'Usually takes', 'Next run', 'Actions'];

export function ScheduleTable(props: {
  pipelines: Pipeline[];
  now: string;
  /** Which runs would go on together; `undefined` while it is not known. */
  meeting: string | null | undefined;
  whyOff: string | undefined;
}) {
  const [css] = useStyletron();
  const [changing, setChanging] = useState<Pipeline>();
  const mark = props.meeting ? 'warning' : 'finished';
  return (
    <Card label="Every schedule">
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px 24px',
          padding: '14px 20px 8px',
        })}
      >
        <CardTitle>Every schedule</CardTitle>
        {props.meeting !== undefined && (
          <span
            className={css({
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              fontSize: '14px',
              lineHeight: '20px',
              fontWeight: 600,
              color: MARKS[mark].ink,
            })}
          >
            <Mark name={mark} />
            {props.meeting ?? 'No two runs meet in the next 31 days'}
          </span>
        )}
      </div>
      <div className={css({ overflowX: 'auto' })}>
        <table
          className={css({
            width: '100%',
            minWidth: '1120px',
            borderCollapse: 'collapse',
            fontSize: '14px',
            lineHeight: '20px',
            color: INK.strong,
            [PHONE]: { display: 'block', minWidth: 0 },
          })}
        >
          <thead className={css({ [PHONE]: { position: 'absolute', left: '-10000px' } })}>
            <tr>
              {HEADERS.map((header, i) => (
                <th
                  key={header}
                  scope="col"
                  className={css({
                    padding: paddingOf(i),
                    textAlign: 'left',
                    fontSize: '13px',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    // The last column needs no title for the eye.
                    color: i === HEADERS.length - 1 ? 'transparent' : INK.soft,
                  })}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={css({ [PHONE]: { display: 'block' } })}>
            {[...props.pipelines].sort(byTimeOfDay).map((pipeline) => (
              <ScheduleRow
                key={idOf(pipeline)}
                pipeline={pipeline}
                now={props.now}
                whyOff={props.whyOff}
                onChange={() => setChanging(pipeline)}
              />
            ))}
          </tbody>
        </table>
      </div>
      {changing && <ChangeTimeDialog pipeline={changing} onClose={() => setChanging(undefined)} />}
    </Card>
  );
}

function ScheduleRow(props: {
  pipeline: Pipeline;
  now: string;
  whyOff: string | undefined;
  onChange: () => void;
}) {
  const [css] = useStyletron();
  const { pipeline, now } = props;
  const [next, then] = nextRun(pipeline, now);
  const cells: ReactNode[] = [
    <OnSwitch key="switch" pipeline={pipeline} inline />,
    <>
      <NameLink to={pipelinePath(pipeline.project, pipeline.key)}>{pipeline.name}</NameLink>
      <Second>
        {pipeline.project_name}&ensp;<Code>{pipeline.engine_id}</Code>
      </Second>
      {pipeline.ready !== 'ready' && (
        <Second>
          {pipeline.ready === 'waiting'
            ? 'Airflow is reading it'
            : (pipeline.ready_problem ?? 'Airflow could not read it')}
        </Second>
      )}
    </>,
    <>
      <strong className={css({ fontWeight: 600 })}>{pipeline.schedule_text}</strong>
      {pipeline.schedule && (
        <Second>
          <Code>{pipeline.schedule}</Code>
        </Second>
      )}
    </>,
    pipeline.finish_by ?? 'No limit',
    pipeline.usual_seconds === null ? 'Not known yet' : lasted(pipeline.usual_seconds),
    <>
      <strong className={css({ fontWeight: 600 })}>{next}</strong>
      <Second>{then}</Second>
    </>,
    pipeline.role === 'viewer' ? (
      <ActionLink
        to={pipelinePath(pipeline.project, pipeline.key)}
        label={`See the runs of ${pipeline.name}`}
      >
        See its runs
      </ActionLink>
    ) : (
      <span
        className={css({
          display: 'flex',
          gap: '16px',
          justifyContent: 'flex-end',
          [PHONE]: { justifyContent: 'flex-start' },
        })}
      >
        {!pipeline.starts_with && (
          <PlainButton label={`Change time of ${pipeline.name}`} onClick={props.onChange}>
            Change time
          </PlainButton>
        )}
        {pipeline.starts_with !== 'file' && (
          <ActionLink
            to={controlPath(pipeline.project, pipeline.key, { do: 'start' })}
            label={`Start ${pipeline.name}`}
            why={props.whyOff}
          >
            Start
          </ActionLink>
        )}
      </span>
    ),
  ];
  const paused =
    pipeline.wanted === 'paused' &&
    [pipeline.paused_by, pipeline.paused_at && shortDay(dayOf(pipeline.paused_at))]
      .filter(Boolean)
      .join(', ');

  return (
    <tr
      className={css({
        [PHONE]: {
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gridTemplateAreas: '"name name" "state state" "runs next" "by usual" "actions actions"',
          gap: '8px 12px',
          padding: '12px 16px 8px',
          borderTop: `1px solid ${LINE}`,
        },
      })}
    >
      {cells.map((cell, i) => (
        <td
          key={AREAS[i]}
          className={css({
            padding: paddingOf(i),
            textAlign: i === cells.length - 1 ? 'right' : 'left',
            borderTop: `1px solid ${LINE}`,
            verticalAlign: 'middle',
            fontVariantNumeric: 'tabular-nums',
            [PHONE]: {
              gridArea: AREAS[i],
              display: 'block',
              minWidth: 0,
              padding: 0,
              borderTop: 0,
              textAlign: 'left',
            },
          })}
        >
          {i >= 2 && i <= 5 && (
            <span
              aria-hidden
              className={css({
                display: 'none',
                [PHONE]: {
                  display: 'block',
                  fontSize: '13px',
                  lineHeight: '18px',
                  color: INK.faint,
                },
              })}
            >
              {HEADERS[i]}
            </span>
          )}
          {cell}
          {i === 0 && paused && <Second>{paused}</Second>}
        </td>
      ))}
    </tr>
  );
}

function Second({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <span
      className={css({ display: 'block', fontSize: '13px', lineHeight: '19px', color: INK.soft })}
    >
      {children}
    </span>
  );
}

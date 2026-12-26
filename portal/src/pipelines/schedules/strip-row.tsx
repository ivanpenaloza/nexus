import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { BAR_COLORS, Mark, MARKS } from '../marks';
import { INK, LINE } from '../parts';
import { pipelinePath } from '../paths';
import { lasted } from '../time';
import { NameLink, PHONE } from './bits';
import { clockOf, resultOf, whyIdle } from './day';

import type { CSSProperties } from 'react';
import type { DayRow, Placed } from './day';

export const USUAL = '#B4D2D9';
export const STRIP_ROW = {
  display: 'grid',
  gridTemplateColumns: '44px 170px minmax(0, 1fr) 172px',
  columnGap: '14px',
  minHeight: '54px',
  padding: '0 20px',
  borderTopStyle: 'solid',
  borderTopColor: LINE,
  borderTopWidth: 0,
  [PHONE]: {
    gridTemplateColumns: '44px minmax(0, 1fr)',
    rowGap: '6px',
    padding: '10px 16px',
    borderTopWidth: '1px',
  },
} as const;
/** More runs than this on one day are summed up. */
const FEW = 3;

type Scale = (minute: number) => number;

export function StripRow(props: {
  row: DayRow;
  day: string;
  now: string;
  at: Scale;
  ticks: number[];
  nowMinute: number | null;
  meetings: { from: number; to: number }[];
  isWaiting: boolean;
}) {
  const [css] = useStyletron();
  const { at, day, now } = props;
  const { pipeline, runs } = props.row;
  const first = runs.find((run) => !run.isFromBefore);
  const isIdle = runs.length === 0;
  return (
    <div className={css(STRIP_ROW)}>
      <span
        className={css({
          alignSelf: 'center',
          fontSize: '14px',
          fontWeight: 600,
          fontVariantNumeric: 'tabular-nums',
          color: INK.strong,
          [PHONE]: { alignSelf: 'start' },
        })}
      >
        {first && clockOf(first.expected)}
      </span>
      <span className={css({ alignSelf: 'center', minWidth: 0 })}>
        <NameLink to={pipelinePath(pipeline.project, pipeline.key)}>{pipeline.name}</NameLink>
      </span>
      {isIdle ? (
        <span
          className={css({
            gridColumn: '3 / -1',
            alignSelf: 'center',
            fontSize: '13px',
            lineHeight: '18px',
            color: INK.soft,
            [PHONE]: { gridColumn: 2 },
          })}
        >
          {props.isWaiting ? 'Looking for its runs' : whyIdle(pipeline, day, now)}
        </span>
      ) : (
        <>
          <div
            aria-hidden
            className={css({
              position: 'relative',
              minWidth: 0,
              overflow: 'hidden',
              [PHONE]: { gridColumn: '1 / -1', order: 3, height: '40px' },
            })}
          >
            {props.meetings.map(({ from, to }) => (
              <Bar key={from} at={at} from={from} to={to} height="100%" color="#FBE3AE" />
            ))}
            {props.ticks.map((minute) => (
              <Line key={minute} left={at(minute)} color="#E7EFF1" />
            ))}
            {runs.map((run) => (
              <RunShapes
                key={`${run.item.at} ${run.item.number}`}
                run={run}
                usual={pipeline.usual_seconds}
                at={at}
                withLimit={runs.length === 1}
              />
            ))}
            {props.nowMinute !== null && (
              <Line left={at(props.nowMinute)} color={INK.strong} width={1.5} />
            )}
          </div>
          <Results row={props.row} now={now} />
        </>
      )}
    </div>
  );
}

/** From back to front: the time allowed, the usual time, and what really happened. */
function RunShapes(props: { run: Placed; usual: number | null; at: Scale; withLimit: boolean }) {
  const [css] = useStyletron();
  const { run, usual, at } = props;
  const { state } = run.item;
  const start = run.from ?? run.expected;
  const end = start + (usual ?? 0) / 60;
  // A run that started on another day leaves only an empty place on its own.
  const isAway = !run.isFromBefore && start >= 1440;
  const isMissing = state === 'missed' || isAway;
  const limitLeft = run.limit === null ? 0 : at(run.limit);
  // The words stand after everything that is drawn.
  const labelLeft = at(Math.max(run.limit ?? 0, ...(isMissing ? [] : [end, run.to ?? 0])));
  const isNearEnd = labelLeft > 90;
  return (
    <>
      {run.limit !== null && !run.isFromBefore && run.limit > run.expected && (
        <>
          <Bar
            at={at}
            from={run.expected}
            to={run.limit}
            height="30px"
            color="#EAF1F3"
            radius={5}
          />
          <Line left={limitLeft} color={INK.strong} width={2} height="30px" />
          {props.withLimit && (
            <span
              className={css({
                position: 'absolute',
                top: '50%',
                fontSize: '13px',
                lineHeight: '18px',
                whiteSpace: 'nowrap',
                color: INK.soft,
              })}
              style={{
                left: `calc(${isNearEnd ? limitLeft : labelLeft}% ${isNearEnd ? '- 6px' : '+ 8px'})`,
                transform: `translate(${isNearEnd ? '-100%' : '0'}, -50%)`,
              }}
            >
              {!isNearEnd && labelLeft > limitLeft && 'limit '}
              {clockOf(run.limit % 1440)}
            </span>
          )}
        </>
      )}
      {isMissing ? (
        <Bar
          at={at}
          from={run.expected}
          to={run.expected + (usual ?? 0) / 60}
          height="14px"
          least={8}
          color="#FFFFFF"
          border={`1.5px dashed ${isAway ? '#A87200' : '#A3003A'}`}
          title={isAway ? 'It should have started here' : 'It should have run here'}
        />
      ) : (
        <>
          {usual !== null && (
            <Bar
              at={at}
              from={start}
              to={end}
              height="18px"
              least={6}
              color={USUAL}
              radius={4}
              title={`Usually takes ${lasted(usual)}`}
            />
          )}
          {state === 'planned' && usual === null && (
            <Bar at={at} from={start} to={start} height="18px" least={6} color={USUAL} />
          )}
          {run.from !== null && run.to !== null && state !== 'planned' && (
            <Bar
              at={at}
              from={run.from}
              to={run.to}
              height="12px"
              color={BAR_COLORS[state]}
              title={`${clockOf((run.from + 1440) % 1440)} to ${state === 'running' ? 'now' : clockOf(run.to % 1440)}`}
            />
          )}
        </>
      )}
    </>
  );
}

const inside = (percent: number) => Math.min(100, Math.max(0, percent));

function Bar(props: {
  at: Scale;
  from: number;
  to: number;
  height: string;
  color: string;
  /** Pixels a bar keeps when its run is too short for the scale. */
  least?: number;
  radius?: number;
  border?: string;
  title?: string;
}) {
  const left = inside(props.at(props.from));
  const width = inside(props.at(props.to)) - left;
  const style: CSSProperties = {
    position: 'absolute',
    boxSizing: 'border-box',
    top: '50%',
    transform: 'translateY(-50%)',
    left: `${left}%`,
    width: `max(${props.least ?? 4}px, ${width}%)`,
    height: props.height,
    borderRadius: props.radius ?? 3,
    backgroundColor: props.color,
    border: props.border,
  };
  return <span title={props.title} style={style} />;
}

function Line(props: { left: number; color: string; width?: number; height?: string }) {
  if (props.left < 0 || props.left > 100) return null;
  const width = props.width ?? 1;
  return (
    <span
      style={{
        position: 'absolute',
        top: '50%',
        transform: 'translateY(-50%)',
        left: `min(${props.left}%, calc(100% - ${width}px))`,
        width,
        height: props.height ?? '100%',
        backgroundColor: props.color,
      }}
    />
  );
}

function Results({ row, now }: { row: DayRow; now: string }) {
  const [css] = useStyletron();
  const { pipeline, runs } = row;
  const results = runs.map((run) => resultOf(run, pipeline, now));
  const word = { display: 'flex', alignItems: 'center', gap: '7px', fontWeight: 600 } as const;
  const isSummed = results.length > FEW;
  const counts = new Map<(typeof results)[number]['mark'], number>();
  if (isSummed) for (const { mark } of results) counts.set(mark, (counts.get(mark) ?? 0) + 1);
  return (
    <div
      className={css({
        alignSelf: 'center',
        display: 'grid',
        gap: '6px',
        padding: '6px 0',
        fontSize: '14px',
        lineHeight: '19px',
        [PHONE]: { gridColumn: 2, order: 2, padding: 0 },
      })}
    >
      {isSummed
        ? [...counts].map(([mark, count]) => (
            <span key={mark} className={css({ ...word, color: MARKS[mark].ink })}>
              <Mark name={mark} />
              {count} {mark === 'waiting' ? 'planned' : MARKS[mark].word.toLowerCase()}
            </span>
          ))
        : results.map(({ mark, head, detail, to }, i) => (
            <span
              key={`${runs[i].item.at} ${runs[i].item.number}`}
              title={runs[i].item.problem ?? undefined}
            >
              <span className={css({ ...word, color: MARKS[mark].ink })}>
                <Mark name={mark} />
                {to ? (
                  <Link
                    to={to}
                    aria-label={`${pipeline.name}: ${head}`}
                    className={css({ color: 'inherit', textUnderlineOffset: '2px' })}
                  >
                    {head}
                  </Link>
                ) : (
                  head
                )}
              </span>
              {detail && (
                <span
                  className={css({
                    display: 'block',
                    paddingLeft: '23px',
                    fontSize: '13px',
                    color: INK.soft,
                  })}
                >
                  {detail}
                </span>
              )}
            </span>
          ))}
    </div>
  );
}

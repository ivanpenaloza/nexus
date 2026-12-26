import { memo } from 'react';
import { useStyletron } from 'baseui';

import { BAR_COLORS, Mark } from '../marks';
import { INK } from '../parts';
import { lasted, secondsOf, shortDay } from '../time';
import { placeOf } from './arrows';
import { placeNotes } from './grid-notes';
import { limitSeconds, timeScale, waitsOf } from './scale';
import { FOCUS } from './ui';
import { markOfRow, runLine } from './words';

import type { PipelineDetail, RunRow } from '../types';
import type { Bar } from './grid-notes';

export const NAME_WIDTH = 130;
export const CHOSEN = '#DCECEF';
export const HATCH = 'repeating-linear-gradient(135deg, #00707F 0 1.5px, #D5E8EB 1.5px 5px)';
export const stripes = (angle: 0 | 90) =>
  `repeating-linear-gradient(${angle}deg, #0B5CAD 0 4px, #8DB8E4 4px 7px)`;

/** From the top to the line where the bars stand, and the tallest bar. */
const BASE = 184;
const TALLEST = 160;
const HEIGHT = 224;

const monthOf = (run: RunRow) => shortDay(run.as_of).split(' ')[1];

/** Names of the months under the days, where a new one starts and has room. */
function monthsOf(runs: RunRow[]) {
  const starts = runs
    .map((run, index) => ({ index, month: monthOf(run) }))
    .filter(({ index, month }) => index === 0 || monthOf(runs[index - 1]) !== month);
  return starts.filter(({ index }, i) => !starts[i + 1] || starts[i + 1].index - index > 1);
}

/** How long every whole run took. */
export const GridBars = memo(function GridBars(props: {
  pipeline: PipelineDetail;
  runs: RunRow[];
  cell: number;
  chosen?: number;
  isAll: boolean;
  now: number;
  onChoose: (run?: number) => void;
  onPoint: (run: number) => void;
}) {
  const [css] = useStyletron();
  const { pipeline, runs, cell, chosen, now } = props;
  const zone = pipeline.timezone;
  const times = runs.map((run) =>
    run.state === 'missed' ? null : (run.seconds ?? secondsOf(run, now))
  );
  const known = times.filter((seconds) => seconds !== null);
  const limit = limitSeconds(pipeline);
  const fair = timeScale(known, pipeline.usual_seconds);
  // The limit helps when it is near the bars; far above, it would only flatten them.
  const hasLimit = limit !== null && limit <= fair.top * 2;
  const scale = hasLimit ? timeScale(known, pipeline.usual_seconds, limit) : fair;
  const heightOf = (seconds: number) => (Math.min(seconds, scale.top) / scale.top) * TALLEST;
  const bars: Bar[] = runs.map((run, i) => ({
    run,
    seconds: times[i],
    height: times[i] === null ? 0 : Math.max(3, heightOf(times[i])),
    isCut: times[i] !== null && scale.isCut(times[i]),
  }));
  const width = runs.length * cell;
  const limitTop = hasLimit ? BASE - heightOf(limit) : null;
  const notes = placeNotes({
    bars,
    titles: new Map(pipeline.blocks.map((block) => [block.id, block.title])),
    zone,
    step: cell,
    base: BASE,
    taken: limitTop === null ? null : limitTop - 18,
  });
  const axis = css({
    position: 'absolute',
    right: '8px',
    fontSize: '13px',
    lineHeight: '16px',
    color: INK.faint,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  });
  const label = css({
    position: 'absolute',
    fontSize: '13px',
    lineHeight: '16px',
    color: INK.strong,
    whiteSpace: 'nowrap',
  });
  // On a phone the notes would be cut by the names of the blocks.
  const wideOnly = css({ '@media screen and (max-width: 900px)': { display: 'none' } });
  const overlay = css({
    position: 'absolute',
    left: `${NAME_WIDTH}px`,
    top: 0,
    pointerEvents: 'none',
  });

  return (
    <div
      role="row"
      className={css({ position: 'relative', display: 'flex', width: 'max-content' })}
    >
      <svg
        aria-hidden
        width={width}
        height={BASE + 2}
        className={overlay}
        style={{ overflow: 'visible' }}
      >
        {scale.ticks.map((tick) => (
          <line
            key={tick}
            x2={width}
            y1={BASE - heightOf(tick) + 0.5}
            y2={BASE - heightOf(tick) + 0.5}
            stroke={tick ? '#E3ECEE' : '#A9BEC5'}
          />
        ))}
        {limitTop !== null && (
          <line
            x2={width}
            y1={limitTop}
            y2={limitTop}
            stroke={INK.strong}
            strokeDasharray="4 3"
            strokeWidth={1.5}
          />
        )}
      </svg>
      <div
        className={css({
          position: 'sticky',
          left: 0,
          zIndex: 3,
          flex: 'none',
          width: `${NAME_WIDTH}px`,
          height: `${HEIGHT}px`,
          backgroundColor: '#FFFFFF',
        })}
      >
        {scale.ticks.map((tick) => (
          <span key={tick} aria-hidden className={axis} style={{ top: BASE - heightOf(tick) - 8 }}>
            {tick ? lasted(tick) : '0'}
          </span>
        ))}
        <button
          type="button"
          role="rowheader"
          data-place={placeOf()}
          tabIndex={props.isAll ? 0 : -1}
          aria-selected={props.isAll}
          onClick={() => props.onChoose(undefined)}
          className={css({
            position: 'absolute',
            left: '12px',
            top: '194px',
            width: `${NAME_WIDTH - 12}px`,
            height: '27px',
            border: 0,
            borderRadius: '8px',
            padding: '0 8px',
            textAlign: 'left',
            fontFamily: 'inherit',
            fontSize: '14px',
            fontWeight: 600,
            cursor: 'pointer',
            color: INK.strong,
            backgroundColor: props.isAll ? CHOSEN : 'transparent',
            ':focus-visible': { ...FOCUS, outlineOffset: '-2px' },
          })}
        >
          All runs
        </button>
      </div>
      {bars.map((bar) => (
        <BarColumn
          key={bar.run.number}
          bar={bar}
          cell={cell}
          isChosen={bar.run.number === chosen}
          isTarget={!props.isAll && bar.run.number === chosen}
          line={runLine(bar.run, now, zone)}
          onChoose={props.onChoose}
          onPoint={props.onPoint}
        />
      ))}
      <div aria-hidden className={overlay} style={{ width, height: HEIGHT, zIndex: 2 }}>
        {limitTop !== null && (
          <span
            className={label}
            style={{
              right: 0,
              top: limitTop - 18,
              fontWeight: 600,
              background: '#FFFFFF',
              paddingLeft: 6,
            }}
          >
            Must finish by {pipeline.finish_by}
          </span>
        )}
        {notes.map((note) => (
          <span
            key={note.run}
            className={`${label} ${wideOnly}`}
            style={{ left: note.left, top: note.top }}
          >
            <strong>{note.day}</strong> {note.text}
          </span>
        ))}
        {monthsOf(runs).map(({ index, month }) => (
          <span
            key={index}
            className={label}
            style={{ left: index * cell + 3, top: 205, color: INK.soft }}
          >
            {month}
          </span>
        ))}
      </div>
    </div>
  );
});

function BarColumn(props: {
  bar: Bar;
  cell: number;
  isChosen: boolean;
  isTarget: boolean;
  line: string;
  onChoose: (run: number) => void;
  onPoint: (run: number) => void;
}) {
  const [css] = useStyletron();
  const { run, height, seconds, isCut } = props.bar;
  const mark = markOfRow(run);
  const isMissed = run.state === 'missed';
  const isGoing = run.state === 'running';
  const width = props.cell > 34 ? 20 : 14;
  const place = {
    position: 'absolute',
    left: `calc(50% - ${width / 2}px)`,
    width: `${width}px`,
  } as const;
  return (
    <button
      type="button"
      role="columnheader"
      data-place={placeOf(run.number)}
      tabIndex={props.isTarget ? 0 : -1}
      aria-label={props.line}
      aria-selected={props.isTarget}
      onClick={() => props.onChoose(run.number)}
      onPointerEnter={() => props.onPoint(run.number)}
      className={css({
        position: 'relative',
        flex: 'none',
        width: `${props.cell}px`,
        height: `${HEIGHT}px`,
        border: 0,
        padding: 0,
        fontFamily: 'inherit',
        fontSize: '13px',
        cursor: 'pointer',
        color: INK.soft,
        zIndex: 1,
        backgroundColor: props.isChosen ? 'rgba(0, 112, 127, 0.14)' : 'transparent',
        ':hover': { color: INK.strong, backgroundColor: 'rgba(0, 112, 127, 0.08)' },
        ':focus-visible': { ...FOCUS, outlineOffset: '-2px' },
      })}
    >
      {height > 0 && (
        <span
          className={css({ ...place, borderRadius: '3px 3px 0 0', overflow: 'hidden' })}
          style={{
            top: BASE - height,
            height,
            background: isGoing ? stripes(0) : BAR_COLORS[run.state],
          }}
        >
          {!isCut &&
            waitsOf(run).map(([from, to]) => (
              <span
                key={from}
                style={{
                  position: 'absolute',
                  inset: `auto 0 ${(from / (seconds ?? 1)) * 100}%`,
                  height: `${((to - from) / (seconds ?? 1)) * 100}%`,
                  background: HATCH,
                }}
              />
            ))}
          {isCut && (
            <span
              style={{
                position: 'absolute',
                inset: '18px -4px auto',
                height: 5,
                background: '#FFFFFF',
                transform: 'skewY(-14deg)',
              }}
            />
          )}
        </span>
      )}
      {!isGoing && mark !== 'finished' && (
        <span
          className={css({ ...place, display: 'flex', justifyContent: 'center' })}
          style={{ top: BASE - height - (isMissed ? 16 : 17) }}
        >
          <Mark name={mark} size={14} />
        </span>
      )}
      <span
        className={css({
          position: 'absolute',
          top: '187px',
          left: 0,
          width: '100%',
          lineHeight: '18px',
          borderRadius: '6px',
          fontWeight: props.isTarget ? 700 : 500,
          color: props.isTarget ? '#FFFFFF' : 'inherit',
          backgroundColor: props.isTarget ? '#003746' : 'transparent',
        })}
      >
        {Number(run.as_of.slice(8))}
      </span>
    </button>
  );
}

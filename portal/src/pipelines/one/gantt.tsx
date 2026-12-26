import { useStyletron } from 'baseui';

import { BAR_COLORS } from '../marks';
import { INK } from '../parts';
import { clock, clockWithSeconds, minutes, secondsOf } from '../time';
import { placeOf, useArrows } from './arrows';
import { axisOf, expectedOf, piecesOf } from './gantt-parts';
import { HATCH, stripes } from './grid-bars';
import { Foot } from './left-parts';
import { limitOf } from './scale';
import { FOCUS } from './ui';
import { blockWord } from './words';

import type { CSSProperties } from 'react';
import type { PipelineDetail, RunBlock, RunRow } from '../types';
import type { Choice, Choose } from './choice';
import type { ChosenRun } from './chosen-run';
import type { Axis, Piece, PieceKind } from './gantt-parts';

const NAMES = 128;
const TIMES = 62;

const LOOKS: Record<PieceKind, { word: string; style: CSSProperties }> = {
  done: { word: 'Working', style: { background: BAR_COLORS.succeeded } },
  failed: { word: 'Try that failed', style: { background: BAR_COLORS.failed } },
  stopped: { word: 'Stopped', style: { background: BAR_COLORS.stopped } },
  wait: { word: 'Until the next try', style: { background: HATCH } },
  running: { word: 'Running', style: { background: stripes(90) } },
  expected: { word: 'Expected', style: { border: '1px dashed #7F98A1' } },
};

/** The blocks of a run over time. */
export function Gantt(props: {
  pipeline: PipelineDetail;
  runs: RunRow[];
  choice: Choice;
  choose: Choose;
  chosen: ChosenRun;
  now: number;
}) {
  const [css] = useStyletron();
  const { pipeline, choice, choose, now } = props;
  const { run, blocks } = props.chosen;
  const { host, onKeyDown } = useArrows({
    runs: props.runs.map((one) => one.number),
    blocks: blocks.map((block) => block.id),
    choice: { ...choice, run: run.number },
    choose,
    needsRun: true,
  });
  const start = new Date(run.started_at ?? run.expected_at).getTime();
  const isGoing = run.state === 'running' && !run.finished_at;
  const expected = isGoing
    ? expectedOf(blocks, pipeline.connections, start, now)
    : new Map<string, Piece>();
  const rows = blocks.map((block) => {
    const next = expected.get(block.id);
    return { block, pieces: [...piecesOf(block, now), ...(next ? [next] : [])] };
  });
  const all = rows.flatMap((row) => row.pieces);
  const last = Math.max(start + 1000, ...all.map((piece) => piece.to));
  const limit = limitOf(run, pipeline.versions);
  // The limit is drawn when it is about as far as the end of the run.
  const hasLimit = limit !== null && limit - start < (last - start) * 1.5;
  const axis = axisOf(start, hasLimit ? Math.max(last, limit) : last);
  const ticks = all.length ? axis.ticks : [];
  const x = (moment: number) => `${((moment - axis.from) / (axis.to - axis.from)) * 100}%`;
  const kinds = (Object.keys(LOOKS) as PieceKind[]).filter((kind) =>
    all.some((piece) => piece.kind === kind)
  );

  return (
    <>
      <div
        ref={host}
        role="group"
        aria-label="The blocks over time. Left and right change the run, up and down the block."
        onKeyDown={onKeyDown}
        className={css({ flex: '1 1 auto', overflowX: 'auto', padding: '16px 20px 16px 0' })}
      >
        <div className={css({ minWidth: '560px' })}>
          <Hours axis={{ ...axis, ticks }} zone={pipeline.timezone} x={x} />
          <div className={css({ position: 'relative' })}>
            <div
              aria-hidden
              className={css({
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${NAMES}px`,
                right: `${TIMES}px`,
              })}
            >
              {ticks.map((tick) => (
                <Upright key={tick} left={x(tick)} line="1px solid #E3ECEE" />
              ))}
              {hasLimit && <Upright left={x(limit)} line={`1.5px dashed ${INK.strong}`} />}
            </div>
            {rows.map(({ block, pieces }) => (
              <GanttRow
                key={block.id}
                block={block}
                pieces={pieces}
                x={x}
                now={now}
                zone={pipeline.timezone}
                isChosen={choice.block === block.id}
                place={placeOf(run.number, block.id)}
                onChoose={() => choose({ run: run.number, block: block.id })}
              />
            ))}
          </div>
        </div>
      </div>
      <Foot>
        {!kinds.length && <span>No block of this run has started.</span>}
        {kinds.map((kind) => (
          <span
            key={kind}
            className={css({ display: 'inline-flex', alignItems: 'center', gap: '7px' })}
          >
            <span
              aria-hidden
              style={{
                width: 20,
                height: 12,
                borderRadius: 3,
                boxSizing: 'border-box',
                ...LOOKS[kind].style,
              }}
            />
            {LOOKS[kind].word}
          </span>
        ))}
        {hasLimit && <span>The dashed line is the time limit, {pipeline.finish_by}</span>}
      </Foot>
    </>
  );
}

function Upright({ left, line }: { left: string; line: string }) {
  return <span style={{ position: 'absolute', top: 0, bottom: 0, left, borderLeft: line }} />;
}

function Hours({ axis, zone, x }: { axis: Axis; zone: string; x: (moment: number) => string }) {
  const [css] = useStyletron();
  const say = axis.hasSeconds ? clockWithSeconds : clock;
  return (
    <div
      aria-hidden
      className={css({
        position: 'relative',
        height: '24px',
        margin: `0 ${TIMES}px 0 ${NAMES}px`,
        fontSize: '13px',
        lineHeight: '18px',
        color: INK.soft,
        fontVariantNumeric: 'tabular-nums',
      })}
    >
      {axis.ticks.map((tick, index) => (
        <span
          key={tick}
          style={{
            position: 'absolute',
            left: x(tick),
            transform: `translateX(${index === 0 ? '0' : '-50%'})`,
          }}
        >
          {say(tick, zone)}
        </span>
      ))}
    </div>
  );
}

function GanttRow(props: {
  block: RunBlock;
  pieces: Piece[];
  x: (moment: number) => string;
  now: number;
  zone: string;
  isChosen: boolean;
  place: string;
  onChoose: () => void;
}) {
  const [css] = useStyletron();
  const { block, pieces, x, now, zone, isChosen } = props;
  const seconds = block.seconds ?? secondsOf(block, now);
  const word = blockWord({ state: block.state, attempts: block.attempts.length });
  const last = pieces[pieces.length - 1];
  const words =
    !pieces.length ||
    block.attempts.length > 1 ||
    !['succeeded', 'running', 'waiting'].includes(block.state)
      ? word
      : '';
  const [begin, end] = last ? [parseFloat(x(pieces[0].from)), parseFloat(x(last.to))] : [0, 0];
  // After the bar, or before it, or nowhere when neither side has room.
  const place =
    end <= 82 ? { left: `${end}%` } : begin >= 20 ? { right: `${100 - begin}%` } : undefined;
  const isShown = seconds !== null && block.state !== 'retrying';
  return (
    <button
      type="button"
      data-place={props.place}
      aria-pressed={isChosen}
      aria-label={`${block.title}: ${word}${isShown ? `, ${minutes(seconds)}` : ''}${
        block.started_at ? `, from ${clockWithSeconds(block.started_at, zone)}` : ''
      }`}
      onClick={props.onChoose}
      className={css({
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        width: '100%',
        height: '66px',
        border: 0,
        padding: 0,
        textAlign: 'left',
        fontFamily: 'inherit',
        fontSize: '14px',
        color: INK.strong,
        cursor: 'pointer',
        backgroundColor: isChosen ? 'rgba(0, 112, 127, 0.07)' : 'transparent',
        ':hover': { backgroundColor: 'rgba(0, 112, 127, 0.05)' },
        ':focus-visible': { ...FOCUS, outlineOffset: '-3px' },
      })}
    >
      <span
        title={block.title}
        className={css({
          position: 'sticky',
          left: 0,
          zIndex: 1,
          flex: 'none',
          boxSizing: 'border-box',
          width: `${NAMES}px`,
          padding: '10px 8px 10px 20px',
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          backgroundColor: isChosen ? '#EDF6F7' : '#FFFFFF',
        })}
      >
        {block.title}
      </span>
      <span className={css({ position: 'relative', flex: '1 1 auto', height: '28px' })}>
        {pieces.map((piece) => (
          <span
            key={`${piece.kind} ${piece.from}`}
            style={{
              position: 'absolute',
              top: 0,
              height: 28,
              boxSizing: 'border-box',
              left: x(piece.from),
              width: `max(3px, calc(${x(piece.to)} - ${x(piece.from)}))`,
              borderRadius: 5,
              ...LOOKS[piece.kind].style,
            }}
          />
        ))}
        {words && place && (
          <span
            className={css({
              position: 'absolute',
              top: '5px',
              padding: '0 6px',
              fontSize: '13px',
              lineHeight: '18px',
              whiteSpace: 'nowrap',
              borderRadius: '4px',
              backgroundColor: '#FFFFFF',
            })}
            style={place}
          >
            {words}
          </span>
        )}
      </span>
      <span
        className={css({
          flex: 'none',
          width: `${TIMES}px`,
          textAlign: 'right',
          color: INK.soft,
          fontVariantNumeric: 'tabular-nums',
        })}
      >
        {isShown ? minutes(seconds) : ''}
      </span>
    </button>
  );
}

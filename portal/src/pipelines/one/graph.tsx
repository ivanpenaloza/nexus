import { useEffect } from 'react';
import { useStyletron } from 'baseui';

import { Mark, markOfBlock, MARKS } from '../marks';
import { INK } from '../parts';
import { minutes, secondsOf } from '../time';
import { placeOf, useArrows } from './arrows';
import { Foot } from './left-parts';
import { FOCUS } from './ui';
import { blockWord, runName, runWord } from './words';

import type { ReactNode } from 'react';
import type { BlockInfo, BlockState, PipelineDetail, RunBlock, RunRow, Stage } from '../types';
import type { Choice, Choose } from './choice';
import type { ChosenRun } from './chosen-run';

const WIDTH = 132;
const HEIGHT = 104;
const COLUMN = 166;
const ROW = 132;

const ICONS: Record<Stage, string> = {
  data: 'M10 2l8 4-8 4-8-4ZM2 10l8 4 8-4M2 14l8 4 8-4',
  extract:
    'M3 5c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3ZM3 5v10c0 1.7 3.1 3 7 3s7-1.3 7-3V5M3 10c0 1.7 3.1 3 7 3s7-1.3 7-3',
  features: 'M3 3h14v14H3ZM3 8h14M8 8v9M13 8v9',
  train:
    'M4 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM10 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM16 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM10 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM9 6l-4 6M11 6l4 6M10 6v8',
  score: 'M3 17V9M8 17V4M13 17v-6M18 17V7',
  evaluate: 'M3 17h14M4 13l4-5 3 3 5-7',
  check: 'M10 2l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V5ZM7 10l2 2 4-4',
};

const BORDERS: Partial<Record<BlockState, string>> = {
  waiting: '1.5px dashed #9DB4BC',
  queued: '1.5px dashed #9DB4BC',
  running: '2px solid #0B5CAD',
  retrying: '2px solid #C48500',
  failed: '2.5px solid #A3003A',
  skipped: '1.5px dotted #7F98A1',
  not_run: '1.5px dotted #7F98A1',
};

/** The order of the blocks, with the states and times of a run when one is chosen. */
export function Graph(props: {
  pipeline: PipelineDetail;
  runs: RunRow[];
  choice: Choice;
  choose: Choose;
  chosen?: ChosenRun;
  now: number;
}) {
  const [css] = useStyletron();
  const { pipeline, runs, choice, choose, chosen, now } = props;
  const { host, onKeyDown } = useArrows({
    runs: runs.map((run) => run.number),
    blocks: pipeline.blocks.map((block) => block.id),
    choice,
    choose,
  });
  const width = Math.max(...pipeline.blocks.map((block) => block.at[0])) * COLUMN + WIDTH;
  const height = Math.max(...pipeline.blocks.map((block) => block.at[1])) * ROW + HEIGHT;
  const chosenColumn = pipeline.blocks.find((block) => block.id === choice.block)?.at[0];
  useEffect(() => {
    const box = host.current;
    if (!box || chosenColumn === undefined) return;
    box.scrollLeft = chosenColumn * COLUMN + WIDTH - box.clientWidth / 2;
  }, [host, chosenColumn]);
  const stateOf = (id: string) => chosen?.blocks.find((block) => block.id === id);

  return (
    <>
      <div
        ref={host}
        role="group"
        aria-label="The blocks in their order. Left and right change the run, up and down the block."
        onKeyDown={onKeyDown}
        className={css({
          flex: '1 1 auto',
          display: 'flex',
          alignItems: 'center',
          minHeight: '330px',
          overflow: 'auto',
          backgroundColor: '#FAFCFD',
          backgroundImage: 'radial-gradient(#D3E2E7 1.1px, transparent 1.1px)',
          backgroundSize: '20px 20px',
        })}
      >
        <div
          className={css({ flex: 'none', margin: '0 auto', padding: '20px', position: 'relative' })}
        >
          <div style={{ position: 'relative', width, height }}>
            <svg
              aria-hidden
              width={width}
              height={height}
              style={{ position: 'absolute', overflow: 'visible' }}
            >
              {pipeline.connections.map(({ from, to, output }) => {
                const start = pipeline.blocks.find((block) => block.id === from);
                const end = pipeline.blocks.find((block) => block.id === to);
                return (
                  start &&
                  end && (
                    <Arrow
                      key={`${from} ${to} ${output}`}
                      from={start.at}
                      to={end.at}
                      state={chosen && (stateOf(to)?.state ?? 'waiting')}
                    />
                  )
                );
              })}
            </svg>
            {pipeline.blocks.map((block) => (
              <Node
                key={block.id}
                block={block}
                ran={stateOf(block.id)}
                hasRun={Boolean(chosen)}
                isChosen={choice.block === block.id}
                place={placeOf(choice.run, block.id)}
                now={now}
                onChoose={() => choose({ block: block.id })}
              />
            ))}
          </div>
        </div>
      </div>
      <Foot>
        <span>
          {chosen
            ? `${runName(chosen.run)}: ${runWord(chosen.run).toLowerCase()}.${
                chosen.run.version === pipeline.version
                  ? ''
                  : ` It used version ${chosen.run.version}; the drawing is of version ${pipeline.version}.`
              }`
            : `The order of the blocks in version ${pipeline.version}. Choose a run to see its states.`}
        </span>
      </Foot>
    </>
  );
}

function Arrow(props: { from: [number, number]; to: [number, number]; state?: BlockState }) {
  const [css] = useStyletron();
  const { from, to, state } = props;
  const [x1, y1] = [from[0] * COLUMN + WIDTH, from[1] * ROW + HEIGHT / 2];
  const [x2, y2] = [to[0] * COLUMN - 2, to[1] * ROW + HEIGHT / 2];
  const middle = (x1 + x2) / 2;
  const isFlowing = state === 'running';
  const isDone = state === 'succeeded' || state === 'failed';
  const colour = !state ? '#7FA0A9' : isFlowing ? '#0B5CAD' : isDone ? '#00707F' : '#A9BEC5';
  return (
    <g fill="none" stroke={colour} strokeWidth={2.5} strokeLinecap="round">
      <path
        d={`M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2 - 4} ${y2}`}
        strokeDasharray={!state || isDone ? undefined : isFlowing ? '6 6' : '2 7'}
        className={
          isFlowing
            ? css({
                animationName: {
                  from: { strokeDashoffset: '24px' },
                  to: { strokeDashoffset: '0' },
                },
                animationDuration: '1s',
                animationIterationCount: 'infinite',
                animationTimingFunction: 'linear',
                '@media (prefers-reduced-motion: reduce)': { animationDuration: '0s' },
              })
            : undefined
        }
      />
      <path d={`M${x2 - 6} ${y2 - 5}L${x2} ${y2}L${x2 - 6} ${y2 + 5}`} />
    </g>
  );
}

function Line({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <span className={css({ display: 'flex', alignItems: 'center', gap: '6px', minHeight: '18px' })}>
      {children}
    </span>
  );
}

function Node(props: {
  block: BlockInfo;
  ran?: RunBlock;
  hasRun: boolean;
  isChosen: boolean;
  place: string;
  now: number;
  onChoose: () => void;
}) {
  const [css] = useStyletron();
  const { block, ran, hasRun, isChosen } = props;
  const usual = block.usual_seconds;
  const seconds =
    ran && ran.state !== 'retrying' ? (ran.seconds ?? secondsOf(ran, props.now)) : null;
  const cell = ran && { state: ran.state, attempts: ran.attempts.length };
  const word = cell
    ? blockWord(cell)
    : hasRun
      ? 'Not in this run'
      : usual === null
        ? 'Has not run yet'
        : `usually ${minutes(usual)}`;
  const time = seconds === null ? '' : minutes(seconds);
  return (
    <button
      type="button"
      data-place={props.place}
      aria-pressed={isChosen}
      aria-label={`${block.title}: ${word}${time && `, ${time}`}`}
      title={block.title}
      onClick={props.onChoose}
      className={css({
        position: 'absolute',
        left: `${block.at[0] * COLUMN}px`,
        top: `${block.at[1] * ROW}px`,
        boxSizing: 'border-box',
        width: `${WIDTH}px`,
        height: `${HEIGHT}px`,
        padding: '11px 11px',
        borderRadius: '14px',
        border: (cell && BORDERS[cell.state]) ?? '1px solid #A9C6CE',
        backgroundColor: '#FFFFFF',
        color: INK.strong,
        textAlign: 'left',
        fontFamily: 'inherit',
        fontSize: '13px',
        lineHeight: '18px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        cursor: 'pointer',
        boxShadow: isChosen
          ? '0 0 0 4px rgba(0, 112, 127, 0.28)'
          : '0 1px 3px rgba(0, 55, 70, 0.08)',
        ':hover': { backgroundColor: '#F6FAFB' },
        ':focus-visible': { ...FOCUS, outlineOffset: '2px' },
      })}
    >
      <Line>
        <svg
          aria-hidden
          width="18"
          height="18"
          viewBox="0 0 20 20"
          fill="none"
          stroke="#00707F"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={ICONS[block.stage]} />
        </svg>
        <span style={{ marginLeft: 'auto', color: INK.soft }}>{time}</span>
      </Line>
      <span
        className={css({
          fontSize: '14px',
          fontWeight: 700,
          width: '100%',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        })}
      >
        {block.title}
      </span>
      {cell ? (
        <span style={{ fontWeight: 700, color: MARKS[markOfBlock(cell)].ink }}>
          <Line>
            <Mark name={markOfBlock(cell)} />
            {word}
          </Line>
        </span>
      ) : (
        <span style={{ color: INK.soft }}>{word}</span>
      )}
    </button>
  );
}

import { memo, useCallback, useEffect } from 'react';
import { useStyletron } from 'baseui';

import { Mark, markOfBlock, MARKS } from '../marks';
import { INK } from '../parts';
import { placeOf, useArrows } from './arrows';
import { SHOWN } from './choice';
import { CHOSEN, GridBars, NAME_WIDTH } from './grid-bars';
import { GridTrack } from './grid-tracks';
import { Foot } from './left-parts';
import { FOCUS, Picker } from './ui';
import { cellLine, markOfRow } from './words';

import type { MarkName } from '../marks';
import type { BlockInfo, PipelineDetail, RunRow } from '../types';
import type { Choice, Choose } from './choice';

export type Pointed = { run: number; block?: string };

/** Every run as a column and every block as a row, as the grid of Airflow. */
export function Grid(props: {
  pipeline: PipelineDetail;
  runs: RunRow[];
  choice: Choice;
  choose: Choose;
  now: number;
  pointed?: Pointed;
  onPoint: (pointed?: Pointed) => void;
}) {
  const [css] = useStyletron();
  const { pipeline, runs, choice, choose, now, pointed, onPoint } = props;
  const cell = Math.min(44, Math.max(24, Math.floor(720 / runs.length)));
  const { host, onKeyDown } = useArrows({
    runs: runs.map((run) => run.number),
    blocks: pipeline.blocks.map((block) => block.id),
    choice,
    choose,
  });
  const chosenAt = runs.findIndex((run) => run.number === choice.run);
  const isAll = choice.block === undefined && chosenAt < 0;

  // The newest runs are at the right, so the grid starts there; later it follows the choice.
  useEffect(() => {
    const box = host.current;
    if (!box) return;
    const room = box.clientWidth - NAME_WIDTH;
    if (chosenAt < 0) box.scrollLeft = box.scrollWidth;
    else if (chosenAt * cell < box.scrollLeft) box.scrollLeft = (chosenAt - 1) * cell;
    else if ((chosenAt + 2) * cell > box.scrollLeft + room)
      box.scrollLeft = (chosenAt + 2) * cell - room;
  }, [host, chosenAt, cell, runs.length]);

  const chooseRun = useCallback((run?: number) => choose({ run, block: undefined }), [choose]);
  const pointRun = useCallback((run: number) => onPoint({ run }), [onPoint]);

  return (
    <>
      <div
        ref={host}
        onPointerLeave={() => onPoint(undefined)}
        className={css({
          // The names stay in view while the rest scrolls under them.
          overflowX: 'auto',
          overflowY: 'hidden',
          flex: '1 1 auto',
          padding: '8px 12px 6px 0',
          '@media screen and (max-width: 700px)': { padding: '8px 0 6px' },
        })}
      >
        <div
          role="grid"
          aria-label="Runs by block. Arrow keys move, Escape goes back to all runs."
          onKeyDown={onKeyDown}
          className={css({ width: 'max-content' })}
        >
          <GridBars
            pipeline={pipeline}
            runs={runs}
            cell={cell}
            chosen={choice.run}
            isAll={isAll}
            now={now}
            onChoose={chooseRun}
            onPoint={pointRun}
          />
          {pipeline.blocks.map((block) => (
            <GridRow
              key={block.id}
              block={block}
              runs={runs}
              cell={cell}
              chosenRun={chosenAt < 0 ? undefined : choice.run}
              isChosen={choice.block === block.id}
              now={now}
              choose={choose}
              onPoint={onPoint}
            />
          ))}
        </div>
        <div className={css({ height: '8px' })} />
        {pipeline.tracks.map((track) => (
          <GridTrack
            key={track.name}
            track={track}
            runs={runs}
            cell={cell}
            chosen={choice.run}
            pointed={pointed?.run ?? (chosenAt < 0 ? undefined : choice.run)}
          />
        ))}
      </div>
      <Foot>
        {marksIn(runs).map((name) => (
          <span
            key={name}
            className={css({ display: 'inline-flex', alignItems: 'center', gap: '7px' })}
          >
            <Mark name={name} />
            {MARKS[name].word}
          </span>
        ))}
        <span
          className={css({
            marginLeft: 'auto',
            display: 'inline-flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '4px 14px',
          })}
        >
          {pipeline.runs_total > SHOWN[0] && (
            <Picker
              label="How many runs to show"
              value={String(choice.shown)}
              options={SHOWN.map((count) => ({ id: String(count), label: `Last ${count} runs` }))}
              onChange={(count) =>
                choose({ shown: SHOWN.find((one) => String(one) === count) }, true)
              }
            />
          )}
          <span className={css({ '@media (hover: none)': { display: 'none' } })}>
            Arrow keys move
          </span>
        </span>
      </Foot>
    </>
  );
}

/** Only the marks that the grid shows now. */
function marksIn(runs: RunRow[]): MarkName[] {
  const used = new Set<MarkName>(
    runs.flatMap((run) => [markOfRow(run), ...run.cells.map(markOfBlock)])
  );
  return (Object.keys(MARKS) as MarkName[]).filter((name) => used.has(name));
}

const GridRow = memo(function GridRow(props: {
  block: BlockInfo;
  runs: RunRow[];
  cell: number;
  chosenRun?: number;
  isChosen: boolean;
  now: number;
  choose: Choose;
  onPoint: (pointed: Pointed) => void;
}) {
  const [css] = useStyletron();
  const { block, runs, cell, chosenRun, isChosen, now, choose, onPoint } = props;
  const isWholeRow = isChosen && chosenRun === undefined;
  const box = (isTarget: boolean, isColumn: boolean) =>
    css({
      flex: 'none',
      width: `${cell}px`,
      height: '32px',
      border: 0,
      padding: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: 'pointer',
      backgroundColor: isColumn ? CHOSEN : 'transparent',
      ':focus-visible': { ...FOCUS, outlineOffset: '-1px', zIndex: 1 },
      ':hover': isTarget ? {} : { backgroundColor: '#C9DFE4' },
    });
  const inner = css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
    width: '18px',
    height: '26px',
    borderRadius: '6px',
  });
  return (
    <div
      role="row"
      className={css({
        display: 'flex',
        width: 'max-content',
        backgroundColor: isChosen ? '#EDF6F7' : 'transparent',
      })}
    >
      <button
        type="button"
        role="rowheader"
        data-place={placeOf(undefined, block.id)}
        tabIndex={isWholeRow ? 0 : -1}
        aria-selected={isWholeRow}
        aria-label={`${block.title}, all runs`}
        title={block.title}
        onClick={() => choose({ run: undefined, block: block.id })}
        className={css({
          position: 'sticky',
          left: 0,
          zIndex: 1,
          flex: 'none',
          width: `${NAME_WIDTH}px`,
          border: 0,
          padding: '0 4px 0 20px',
          textAlign: 'left',
          fontFamily: 'inherit',
          fontSize: '14px',
          fontWeight: 600,
          color: INK.strong,
          cursor: 'pointer',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          backgroundColor: isWholeRow ? CHOSEN : isChosen ? '#EDF6F7' : '#FFFFFF',
          ':hover': { color: '#00707F', textDecoration: 'underline' },
          ':focus-visible': { ...FOCUS, outlineOffset: '-2px' },
        })}
      >
        {block.title}
      </button>
      {runs.map((run) => {
        const one = run.cells.find((item) => item.id === block.id);
        const mark = one && markOfBlock(one);
        const isTarget = isChosen && run.number === chosenRun;
        return (
          <button
            key={run.number}
            type="button"
            role="gridcell"
            data-place={placeOf(run.number, block.id)}
            tabIndex={isTarget ? 0 : -1}
            aria-selected={isTarget}
            aria-label={cellLine(block.title, run, one, now)}
            onClick={() => choose({ run: run.number, block: block.id })}
            onPointerEnter={() => onPoint({ run: run.number, block: block.id })}
            className={box(isTarget, run.number === chosenRun)}
          >
            {mark && (
              <span
                className={inner}
                style={{
                  background: MARKS[mark].surface,
                  border: mark === 'waiting' ? '1px dashed #9DB4BC' : undefined,
                  boxShadow: isTarget ? '0 0 0 2.5px #003746' : undefined,
                }}
              >
                <Mark name={mark} size={13} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
});

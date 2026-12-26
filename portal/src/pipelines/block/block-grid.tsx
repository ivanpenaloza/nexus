import { useRef } from 'react';
import { useStyletron } from 'baseui';
import { useNavigate } from 'react-router-dom';

import { TextLink } from '../../components/text-link';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { lowerFirst } from '../control/words';
import { useNow, useRuns } from '../hooks';
import { BAR_COLORS, BLOCK_WORDS, Mark, markOfBlock, markOfRun, RUN_WORDS } from '../marks';
import { Card, LINE } from '../parts';
import { blockPath, pipelinePath } from '../paths';
import { lasted, minutes, secondsOf, shortDay } from '../time';
import { colorOf } from './drawings';
import { Bars, Row } from './grid-parts';

import type { KeyboardEvent } from 'react';
import type { BlockInfo, PipelineDetail, RunCell, RunRow } from '../types';

const SHOWN = 10;
const NEWEST = 30;

/** The runs beside each other so that the chosen one has some at both sides. */
function around(runs: RunRow[], chosen: number): RunRow[] {
  const found = runs.findIndex((run) => run.number === chosen);
  const index = found < 0 ? runs.length - 1 : found;
  const end = Math.min(runs.length, Math.max(SHOWN, index + 5));
  return runs.slice(Math.max(0, end - SHOWN), end);
}

type Props = { detail: PipelineDetail; run: number; block: BlockInfo };

/** A small grid of the last runs, to move between runs and blocks, and the time run by run. */
export function BlockGrid({ detail, run, block }: Props) {
  const [css] = useStyletron();
  const navigate = useNavigate();
  const newest = detail.last_run?.number ?? run;
  const page = useRuns(detail.project, detail.key, Math.max(NEWEST, newest - run + SHOWN));
  const all = page.data?.runs ?? [];
  const runs = around(all, run);
  const now = useNow(runs.some((one) => one.state === 'running'));
  const place = all.findIndex((one) => one.number === run);
  const open = (toRun: number, toBlock = block.id) =>
    navigate(blockPath(detail.project, detail.key, toRun, toBlock));
  const chosen = all[place];
  const secondsOfRun = (one: RunRow) => one.seconds ?? secondsOf(one, now) ?? 0;
  const cellOf = (one: RunRow) => one.cells.find((cell) => cell.id === block.id);
  const secondsOfCell = (cell: RunCell | undefined) =>
    cell ? (cell.seconds ?? secondsOf(cell, now) ?? 0) : 0;
  const longestRun = Math.max(1, ...runs.map(secondsOfRun));
  const usual = block.usual_seconds;
  const longestCell = Math.max(...runs.map((one) => secondsOfCell(cellOf(one))));
  const top = Math.max(1, longestCell, usual ?? 0);
  return (
    <Card label="Blocks by run">
      <div
        className={css({
          padding: '16px 18px 12px',
          '@media (max-width: 760px)': { padding: '14px 10px 10px' },
        })}
      >
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          })}
        >
          <h2 className={css({ margin: 0, fontSize: '18px', lineHeight: '24px' })}>Grid</h2>
          <div className={css({ display: 'flex', alignItems: 'center', gap: '4px' })}>
            <Step label="Earlier run" to={all[place - 1]?.number} onOpen={open} isBack />
            <span
              className={css({
                minWidth: '112px',
                textAlign: 'center',
                fontSize: '14px',
                fontWeight: 600,
              })}
            >
              Run {run}
              {chosen && `, ${shortDay(chosen.as_of)}`}
            </span>
            <Step
              label="Later run"
              to={place < 0 ? undefined : all[place + 1]?.number}
              onOpen={open}
            />
          </div>
        </div>
        <Bars
          runs={runs}
          chosen={run}
          height={56}
          label={
            <>
              Whole run
              <br />
              longest {minutes(longestRun)}
            </>
          }
          heightOf={(one) => (one.started_at ? secondsOfRun(one) / longestRun : 0)}
          colorOf={(one) => BAR_COLORS[one.state]}
          titleOf={(one) =>
            `Run ${one.number}, ${shortDay(one.as_of)}: ${markOfRun(one) === 'late' ? 'finished late' : lowerFirst(RUN_WORDS[one.state])}${one.started_at ? `, ${lasted(secondsOfRun(one))}` : ''}`
          }
        />
        <Row
          label="Day"
          runs={runs}
          chosen={run}
          render={(one) => (
            <span
              style={{
                fontSize: 13,
                lineHeight: '24px',
                fontWeight: one.number === run ? 700 : 400,
              }}
            >
              {Number(one.as_of.slice(8))}
            </span>
          )}
        />
        <Cells detail={detail} runs={runs} run={run} block={block.id} onOpen={open} />
        <div
          className={css({
            marginTop: '14px',
            paddingTop: '14px',
            borderTop: `1px solid ${LINE}`,
          })}
        >
          <h3 className={css({ margin: 0, fontSize: '14px', lineHeight: '20px' })}>
            Time of {block.title}, run by run
          </h3>
          <Bars
            runs={runs}
            chosen={run}
            height={72}
            line={usual === null ? undefined : usual / top}
            label={
              <>
                {usual !== null && (
                  <>
                    usually {minutes(usual)}
                    <br />
                  </>
                )}
                longest {minutes(longestCell)}
              </>
            }
            heightOf={(one) => secondsOfCell(cellOf(one)) / top}
            colorOf={(one) => colorOf(cellOf(one)?.state ?? 'waiting')}
            titleOf={(one) => {
              const seconds = secondsOfCell(cellOf(one));
              return `${block.title}, run ${one.number}: ${seconds ? lasted(seconds) : 'did not run'}`;
            }}
          />
        </div>
        <p className={css({ margin: '10px 0 4px', fontSize: '15px' })}>
          <TextLink to={pipelinePath(detail.project, detail.key)}>
            See all {detail.runs_total.toLocaleString('en-US')} runs
          </TextLink>
        </p>
      </div>
    </Card>
  );
}

function Step(props: {
  label: string;
  to: number | undefined;
  isBack?: boolean;
  onOpen: (run: number) => void;
}) {
  const [css] = useStyletron();
  const { to } = props;
  return (
    <button
      type="button"
      aria-label={to === undefined ? `No ${lowerFirst(props.label)}` : `${props.label}, ${to}`}
      disabled={to === undefined}
      onClick={() => to !== undefined && props.onOpen(to)}
      className={css({
        display: 'grid',
        placeItems: 'center',
        width: '36px',
        height: '36px',
        padding: 0,
        border: 0,
        borderRadius: '18px',
        backgroundColor: 'transparent',
        color: NEXUS_PALETTE.teal800,
        cursor: 'pointer',
        ':hover': { backgroundColor: NEXUS_PALETTE.teal50 },
        ':disabled': { color: '#9DB4BC', cursor: 'default', backgroundColor: 'transparent' },
        ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}` },
      })}
    >
      <svg width={16} height={16} viewBox="0 0 20 20" aria-hidden>
        <path
          d={props.isBack ? 'M12 4l-6 6 6 6' : 'M8 4l6 6-6 6'}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/** The state of every block in every run. The arrow keys move between the cells. */
function Cells(props: {
  detail: PipelineDetail;
  runs: RunRow[];
  run: number;
  block: string;
  onOpen: (run: number, block: string) => void;
}) {
  const [css] = useStyletron();
  const grid = useRef<HTMLDivElement>(null);
  const { detail, runs, run, block } = props;
  const isShown = runs.some((one) => one.number === run);

  const handleKey = (event: KeyboardEvent, row: number, column: number) => {
    const last = runs.length - 1;
    const to = {
      ArrowLeft: [row, column - 1],
      ArrowRight: [row, column + 1],
      ArrowUp: [row - 1, column],
      ArrowDown: [row + 1, column],
      Home: [row, 0],
      End: [row, last],
    }[event.key];
    if (!to) return;
    event.preventDefault();
    grid.current?.querySelector<HTMLElement>(`[data-at="${to.join('/')}"]`)?.focus();
  };

  return (
    <div ref={grid} role="grid" aria-label="Blocks by run, the newest run at the right">
      {detail.blocks.map((info, r) => (
        <Row
          key={info.id}
          role="row"
          label={info.title}
          runs={runs}
          chosen={run}
          isStrong={info.id === block}
          render={(one, c) => {
            const cell = one.cells.find((found) => found.id === info.id);
            // A block of another version of the pipeline is not in every run.
            if (!cell) return null;
            const isChosen = one.number === run && info.id === block;
            const isStop = isChosen || (!isShown && r === 0 && c === 0);
            const mark = markOfBlock(cell);
            const words = `${info.title}, run ${one.number}, ${shortDay(one.as_of)}: ${
              mark === 'again'
                ? `finished at try ${cell.attempts}`
                : lowerFirst(BLOCK_WORDS[cell.state])
            }`;
            return (
              <button
                type="button"
                data-at={`${r}/${c}`}
                aria-current={isChosen ? 'page' : undefined}
                aria-label={words}
                title={words}
                tabIndex={isStop ? 0 : -1}
                onClick={() => props.onOpen(one.number, info.id)}
                onKeyDown={(event) => handleKey(event, r, c)}
                className={css({
                  display: 'grid',
                  placeItems: 'center',
                  width: '24px',
                  height: '30px',
                  padding: 0,
                  border: 0,
                  borderRadius: '6px',
                  cursor: 'pointer',
                  backgroundColor: isChosen ? '#FFFFFF' : 'transparent',
                  boxShadow: isChosen ? `inset 0 0 0 2px ${NEXUS_PALETTE.teal600}` : 'none',
                  ':hover': {
                    boxShadow: `inset 0 0 0 2px ${isChosen ? NEXUS_PALETTE.teal600 : '#A9C6CE'}`,
                  },
                  ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}` },
                })}
              >
                <Mark name={mark} />
              </button>
            );
          }}
        />
      ))}
    </div>
  );
}

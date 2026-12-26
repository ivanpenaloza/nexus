import { useStyletron } from 'baseui';

import { Mark } from '../marks';
import { INK } from '../parts';
import { clock, lasted, minutes, shortDay } from '../time';
import { Chevron } from './panel-frame';
import { FOCUS, Lead, Note, PADDING, SmallTitle } from './ui';
import { counted, expectedEnd, isAgain, listed, markOfRow } from './words';

import type { BlockInfo, PipelineDetail, RunRow } from '../types';
import type { Choose } from './choice';

/** The newest run and the last ones that did not go as usual. */
const MOST = 5;

/** How the runs that are shown went, in a sentence or two. */
export function summaryOf(runs: RunRow[], hasLimit: boolean, isEveryRun: boolean): string {
  const finished = runs.filter((run) => run.state === 'succeeded');
  const late = finished.filter((run) => run.is_late).length;
  const failed = runs.filter((run) => run.state === 'failed').length;
  const missed = runs.filter((run) => run.state === 'missed').length;
  const stopped = runs.filter((run) => run.state === 'stopped').length;
  const onTime =
    !hasLimit || !finished.length
      ? ''
      : late
        ? `, ${finished.length - late} of them on time`
        : ', all on time';
  const main = isEveryRun
    ? `${counted(finished.length, 'run')} finished${onTime}.`
    : `In the last ${runs.length} runs, ${finished.length} finished${onTime}.`;
  const others = [
    failed && `${failed} failed`,
    missed && `${missed} ${missed === 1 ? 'was' : 'were'} missed`,
    stopped && `${stopped} ${stopped === 1 ? 'was' : 'were'} stopped`,
  ].filter((text) => typeof text === 'string');
  return `${main}${others.length ? ` ${listed(others)}.` : ''}`;
}

function lineOf(run: RunRow, pipeline: PipelineDetail, now: number): string {
  const zone = pipeline.timezone;
  const end = run.finished_at ? ` at ${clock(run.finished_at, zone)}` : '';
  switch (run.state) {
    case 'requested':
      return 'Asked for. Airflow does not have it yet';
    case 'queued':
      return 'Waiting for its turn';
    case 'running': {
      const ends = expectedEnd(run, pipeline.usual_seconds);
      return `Running, ${run.blocks_done} of ${counted(run.blocks_total, 'block')} finished${
        ends && ends > now ? `. Ends about ${clock(ends, zone)}` : ''
      }`;
    }
    case 'failed':
      return `${run.failed_block?.title ?? 'It'} failed${run.problem ? `: ${run.problem}` : end}`;
    case 'missed':
      return run.problem ?? `Missed. It did not start at ${clock(run.expected_at, zone)}`;
    case 'stopped':
      return run.problem ?? `Stopped${end}`;
    case 'succeeded': {
      if (run.is_late) return `Ended late${end}`;
      const again = run.cells.find(isAgain);
      const title = pipeline.blocks.find((block) => block.id === again?.id)?.title;
      if (again) return `${title ?? again.id} worked on try ${again.attempts}`;
      return `Finished${end}${pipeline.finish_by ? ', on time' : ''}`;
    }
  }
}

/** What the person should know first about all the runs. */
export function Overview(props: {
  pipeline: PipelineDetail;
  runs: RunRow[];
  hasMore: boolean;
  choose: Choose;
  now: number;
}) {
  const [css] = useStyletron();
  const { pipeline, runs, choose, now } = props;
  const newestFirst = [...runs].reverse();
  const look = newestFirst
    .filter((run, index) => index === 0 || markOfRow(run) !== 'finished')
    .slice(0, MOST);
  const row = css({
    display: 'grid',
    gridTemplateColumns: '20px 54px minmax(0, 1fr) 12px',
    gap: '10px',
    alignItems: 'center',
    width: '100%',
    border: 0,
    borderTop: '1px solid #EDF2F4',
    padding: `9px ${PADDING}px`,
    backgroundColor: 'transparent',
    textAlign: 'left',
    fontFamily: 'inherit',
    fontSize: '14px',
    lineHeight: '20px',
    color: INK.strong,
    cursor: 'pointer',
    overflowWrap: 'anywhere',
    ':hover': { backgroundColor: '#F1F6F8' },
    ':focus-visible': { ...FOCUS, outlineOffset: '-3px' },
  });
  return (
    <>
      <Lead>
        {runs.length
          ? summaryOf(runs, pipeline.finish_by !== null, !props.hasMore)
          : 'It has not run yet.'}{' '}
        {pipeline.needs_person && <strong>{pipeline.needs_person}.</strong>}
      </Lead>
      {look.map((run) => (
        <button
          key={run.number}
          type="button"
          className={row}
          onClick={() => choose({ run: run.number, block: run.failed_block?.id })}
        >
          <Mark name={markOfRow(run)} />
          <strong>{shortDay(run.as_of)}</strong>
          <span>{lineOf(run, pipeline, now)}</span>
          <Chevron />
        </button>
      ))}
      <UsualTimes pipeline={pipeline} choose={choose} />
    </>
  );
}

function UsualTimes({ pipeline, choose }: { pipeline: PipelineDetail; choose: Choose }) {
  const [css] = useStyletron();
  const longest = Math.max(1, ...pipeline.blocks.map((block) => block.usual_seconds ?? 0));
  if (pipeline.blocks.every((block) => block.usual_seconds === null)) {
    return <Note>The usual time of each block appears here after its first good run.</Note>;
  }
  const bar = (block: BlockInfo) => (
    <button
      key={block.id}
      type="button"
      onClick={() => choose({ block: block.id })}
      aria-label={
        block.usual_seconds === null
          ? `${block.title}, has not run yet`
          : `${block.title}, usually ${lasted(block.usual_seconds)}`
      }
      className={css({
        display: 'grid',
        gridTemplateColumns: '118px minmax(0, 1fr) 48px',
        gap: '12px',
        alignItems: 'center',
        width: '100%',
        border: 0,
        padding: `4px ${PADDING}px`,
        backgroundColor: 'transparent',
        textAlign: 'left',
        fontFamily: 'inherit',
        fontSize: '14px',
        color: INK.strong,
        cursor: 'pointer',
        ':hover': { backgroundColor: '#F1F6F8' },
        ':focus-visible': { ...FOCUS, outlineOffset: '-3px' },
      })}
    >
      <span className={css({ overflowWrap: 'anywhere' })}>{block.title}</span>
      <span
        style={{
          height: 12,
          minWidth: 3,
          width: `${((block.usual_seconds ?? 0) / longest) * 100}%`,
          borderRadius: '0 4px 4px 0',
          background: '#00707F',
        }}
      />
      <span className={css({ textAlign: 'right', fontVariantNumeric: 'tabular-nums' })}>
        {block.usual_seconds === null ? '' : minutes(block.usual_seconds)}
      </span>
    </button>
  );
  return (
    <div className={css({ borderTop: '1px solid #EDF2F4', paddingBottom: '12px' })}>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          paddingRight: `${PADDING}px`,
          fontSize: '14px',
          color: INK.soft,
        })}
      >
        <SmallTitle>Usual time of each block</SmallTitle>
        {pipeline.usual_seconds !== null && (
          <span className={css({ paddingLeft: `${PADDING}px` })}>
            Whole run {lasted(pipeline.usual_seconds)}
          </span>
        )}
      </div>
      {pipeline.blocks.map(bar)}
    </div>
  );
}

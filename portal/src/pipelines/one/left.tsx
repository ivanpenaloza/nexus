import { useState } from 'react';
import { useStyletron } from 'baseui';

import { Loading, Problem } from '../../components/layout';
import { INK, LINE, Segments } from '../parts';
import { Gantt } from './gantt';
import { Graph } from './graph';
import { Grid } from './grid';
import { RunPicker } from './left-parts';
import { cellLine, counted, dayWords, runLine, whenWords, zoneWords } from './words';

import type { PipelineDetail, RunRow } from '../types';
import type { Choice, Choose, View } from './choice';
import type { ChosenRun } from './chosen-run';
import type { Pointed } from './grid';

const VIEWS: { id: View; label: string }[] = [
  { id: 'grid', label: 'Grid' },
  { id: 'graph', label: 'Graph' },
  { id: 'gantt', label: 'Gantt' },
];

/** The three views of Airflow: every run, the order of the blocks, and one run over time. */
export function Left(props: {
  pipeline: PipelineDetail;
  /** Oldest first. */
  runs: RunRow[];
  choice: Choice;
  choose: Choose;
  chosen?: ChosenRun;
  error: unknown;
  now: number;
}) {
  const [css] = useStyletron();
  const [pointed, setPointed] = useState<Pointed>();
  const { pipeline, runs, choice, choose, chosen, now } = props;
  const { view } = choice;
  const shared = { pipeline, runs, choice, choose, now };
  const newest = runs[runs.length - 1]?.number;

  const open = (next: View) =>
    choose(next === 'gantt' ? { view: next, run: choice.run ?? newest } : { view: next });

  return (
    <section
      aria-label="Runs and blocks"
      className={css({ display: 'flex', flexDirection: 'column', minWidth: 0 })}
    >
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px 16px',
          minHeight: '58px',
          boxSizing: 'border-box',
          padding: '8px 16px',
          borderBottom: `1px solid ${LINE}`,
        })}
      >
        <Segments label="View" options={VIEWS} value={view} onChange={open} />
        {view === 'grid' ? (
          runs.length > 0 && <Readout {...{ pipeline, runs, now, pointed }} />
        ) : (
          <RunPicker
            runs={runs}
            run={choice.run}
            allowsNone={view === 'graph'}
            onChoose={(run) => choose({ run })}
          />
        )}
      </div>
      {view === 'graph' ? (
        <Graph {...shared} chosen={chosen} />
      ) : !runs.length ? (
        <NoRuns pipeline={pipeline} />
      ) : view === 'grid' ? (
        <Grid {...shared} pointed={pointed} onPoint={setPointed} />
      ) : chosen ? (
        <Gantt {...shared} chosen={chosen} />
      ) : props.error ? (
        <Problem error={props.error} />
      ) : (
        <Loading />
      )}
    </section>
  );
}

/** What the pointer is on; else which runs the grid shows. */
function Readout(props: {
  pipeline: PipelineDetail;
  runs: RunRow[];
  pointed?: Pointed;
  now: number;
}) {
  const [css] = useStyletron();
  const { pipeline, runs, pointed, now } = props;
  const run = runs.find((one) => one.number === pointed?.run);
  const block = pipeline.blocks.find((one) => one.id === pointed?.block);
  const days = runs.map((one) => one.as_of).sort();
  const [first, last] = [days[0], days[days.length - 1]];
  const range = first === last ? dayWords(first) : `${dayWords(first)} to ${dayWords(last)}`;
  const text = !run
    ? `${counted(runs.length, 'run')}, ${range}, ${zoneWords(pipeline.timezone)}`
    : block
      ? cellLine(
          block.title,
          run,
          run.cells.find((cell) => cell.id === block.id),
          now
        )
      : runLine(run, now, pipeline.timezone);
  return (
    <span
      className={css({
        flex: '1 1 240px',
        fontSize: '14px',
        lineHeight: '20px',
        color: INK.soft,
        fontVariantNumeric: 'tabular-nums',
        '@media screen and (min-width: 700px)': { textAlign: 'right' },
      })}
    >
      {text}
    </span>
  );
}

function NoRuns({ pipeline }: { pipeline: PipelineDetail }) {
  const [css] = useStyletron();
  const [next] = pipeline.next_runs;
  return (
    <div
      className={css({
        flex: '1 1 auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '6px',
        minHeight: '330px',
        padding: '24px',
        textAlign: 'center',
        fontSize: '15px',
        lineHeight: '22px',
        color: INK.soft,
      })}
    >
      <strong className={css({ fontSize: '18px', color: INK.strong })}>No runs yet</strong>
      {next
        ? `The first run starts ${whenWords(next, pipeline.timezone)}.`
        : pipeline.role === 'viewer'
          ? 'The runs appear here when someone starts one.'
          : 'Start a run and it appears here, block by block.'}
    </div>
  );
}

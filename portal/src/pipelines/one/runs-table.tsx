import { useState } from 'react';
import { useStyletron } from 'baseui';

import { MarkedWord, markOfBlock } from '../marks';
import { clockWithSeconds, minutes, secondsOf, shortDay } from '../time';
import { SHOWN } from './choice';
import { PanelTable } from './table';
import { ActionButton, Chips, Note, PADDING, PlainButton } from './ui';
import { blockWord, isAgain, markOfRow, runWord, startedBy } from './words';

import type { PipelineDetail, RunRow } from '../types';
import type { Choice, Choose } from './choice';

type Filter = 'all' | 'failed' | 'late' | 'again' | 'missed';
const FILTERS: { id: Filter; word: string; keeps: (run: RunRow) => boolean }[] = [
  { id: 'all', word: 'All', keeps: () => true },
  { id: 'failed', word: 'Failed', keeps: (run) => run.state === 'failed' },
  { id: 'late', word: 'Late', keeps: (run) => run.is_late },
  { id: 'again', word: 'More than one try', keeps: (run) => run.cells.some(isAgain) },
  { id: 'missed', word: 'Missed', keeps: (run) => run.state === 'missed' },
];

const nameOf = (run: RunRow) => `${run.number}, ${shortDay(run.as_of)}`;

/** The runs as a list, the newest first. */
export function RunsTable(props: {
  pipeline: PipelineDetail;
  runs: RunRow[];
  hasMore: boolean;
  choice: Choice;
  choose: Choose;
  now: number;
}) {
  const [css] = useStyletron();
  const [filter, setFilter] = useState<Filter>('all');
  const { pipeline, runs, choice, choose, now } = props;
  if (!runs.length) return <Note>It has not run yet.</Note>;
  const options = FILTERS.map((one) => ({ ...one, count: runs.filter(one.keeps).length })).filter(
    (one) => one.id === 'all' || one.count > 0
  );
  const on = options.find((one) => one.id === filter) ?? options[0];
  const more = SHOWN.find((count) => count > choice.shown);
  return (
    <>
      <div className={css({ padding: `12px ${PADDING}px 4px` })}>
        <Chips
          label="Show"
          value={on.id}
          options={options.map(({ id, word, count }) => ({ id, label: `${word}, ${count}` }))}
          onChange={setFilter}
        />
      </div>
      <PanelTable
        caption={`Runs of ${pipeline.name}`}
        rows={runs.filter(on.keeps).reverse()}
        rowKey={(run) => run.number}
        columns={[
          {
            label: 'Run',
            width: 21,
            cell: (run) => (
              <PlainButton onClick={() => choose({ run: run.number })}>{nameOf(run)}</PlainButton>
            ),
          },
          {
            label: 'State',
            width: 32,
            cell: (run) => <MarkedWord name={markOfRow(run)} word={runWord(run)} />,
          },
          { label: 'Started by', width: 19, cell: startedBy },
          {
            label: 'Ended',
            width: 15,
            cell: (run) =>
              run.finished_at ? clockWithSeconds(run.finished_at, pipeline.timezone) : '',
          },
          {
            label: 'Lasted',
            width: 13,
            cell: (run) => {
              const seconds = run.seconds ?? secondsOf(run, now);
              return seconds === null ? '' : minutes(seconds);
            },
          },
        ]}
      />
      {props.hasMore && more && (
        <div className={css({ padding: `12px ${PADDING}px` })}>
          <ActionButton isSmall onClick={() => choose({ shown: more }, true)}>
            Show {more} runs
          </ActionButton>
        </div>
      )}
    </>
  );
}

/** One block in every run, the newest first. */
export function BlockRunsTable(props: {
  pipeline: PipelineDetail;
  runs: RunRow[];
  block: string;
  choose: Choose;
  now: number;
}) {
  const { pipeline, runs, block, choose, now } = props;
  const rows = [...runs].reverse().flatMap((run) => {
    const cell = run.cells.find((one) => one.id === block);
    return cell ? [{ run, cell }] : [];
  });
  if (!rows.length) return <Note>It has not run yet.</Note>;
  return (
    <PanelTable
      caption="This block in each run"
      rows={rows}
      rowKey={({ run }) => run.number}
      columns={[
        {
          label: 'Run',
          width: 26,
          cell: ({ run }) => (
            <PlainButton onClick={() => choose({ run: run.number })}>{nameOf(run)}</PlainButton>
          ),
        },
        {
          label: 'State',
          width: 36,
          cell: ({ cell }) => <MarkedWord name={markOfBlock(cell)} word={blockWord(cell)} />,
        },
        {
          label: 'Started',
          width: 20,
          cell: ({ cell }) =>
            cell.started_at ? clockWithSeconds(cell.started_at, pipeline.timezone) : '',
        },
        {
          label: 'Lasted',
          width: 18,
          cell: ({ cell }) => {
            const seconds = cell.seconds ?? secondsOf(cell, now);
            return seconds === null ? '' : minutes(seconds);
          },
        },
      ]}
    />
  );
}

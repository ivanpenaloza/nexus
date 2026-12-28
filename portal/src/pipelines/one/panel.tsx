import { Loading, Problem } from '../../components/layout';
import { isAboutData } from '../about-data';
import { markOfBlock } from '../marks';
import { shortDay } from '../time';
import { Actions } from './actions';
import { BlockOverview, BlockSettings } from './block-panel';
import { CellDetails, CellOverview } from './cell-panel';
import { subjectOf } from './choice';
import { CodeTab, CodeView } from './code';
import { Overview } from './overview';
import { PanelFrame } from './panel-frame';
import { PastDaysTab } from './past-days';
import { BlocksTable, PipelineDetails } from './pipeline-details';
import { RunBlocks, RunDetails, RunHistory } from './run-panel';
import { BlockRunsTable, RunsTable } from './runs-table';
import { Note } from './ui';
import { Versions } from './versions';
import { blockWord, dayTitle, markOfRow, modeWords, runName, runWord } from './words';

import type { ReactNode } from 'react';
import type { PipelineDetail, RunRow } from '../types';
import type { Choice, Choose } from './choice';
import type { ChosenRun } from './chosen-run';

type PanelProps = {
  pipeline: PipelineDetail;
  runs: RunRow[];
  hasMore: boolean;
  choice: Choice;
  choose: Choose;
  chosen?: ChosenRun;
  /** Why the chosen run could not be read. */
  error: unknown;
  now: number;
};

/** All about what is chosen: every run, one run, one block, or one block of one run. */
export function Panel(props: PanelProps) {
  switch (subjectOf(props.choice)) {
    case 'pipeline':
      return <AllRunsPanel {...props} />;
    case 'block':
      return <BlockPanel {...props} />;
    default:
      return <RunPanel {...props} />;
  }
}

const toAll = (choose: Choose) => ({
  label: 'All runs',
  onClick: () => choose({ run: undefined, block: undefined, view: 'grid' }),
});

function AllRunsPanel(props: PanelProps) {
  const { pipeline, runs, choice, choose } = props;
  const mode = modeWords(pipeline);
  return (
    <PanelFrame
      steps={[
        {
          label: `Pipeline version ${pipeline.version}${mode && `, ${mode[0].toLowerCase()}${mode.slice(1)}`}`,
        },
      ]}
      title="All runs"
      tab={choice.tab}
      onTab={(tab) => choose({ tab })}
      tabs={[
        { id: 'overview', label: 'Overview', body: () => <Overview {...props} /> },
        { id: 'runs', label: 'Runs', body: () => <RunsTable {...props} /> },
        {
          id: 'blocks',
          label: 'Blocks',
          body: () => <BlocksTable pipeline={pipeline} choose={choose} />,
        },
        // A pipeline that follows its data has no past days to ask for.
        ...(isAboutData(pipeline.blocks)
          ? []
          : [
              {
                id: 'past',
                label: 'Past days',
                body: () => <PastDaysTab pipeline={pipeline} runs={runs} />,
              },
            ]),
        { id: 'versions', label: 'Versions', body: () => <Versions pipeline={pipeline} /> },
        { id: 'code', label: 'Code', body: () => <CodeTab pipeline={pipeline} /> },
        {
          id: 'details',
          label: 'Details',
          body: () => <PipelineDetails pipeline={pipeline} />,
        },
      ]}
    />
  );
}

function BlockPanel(props: PanelProps) {
  const { pipeline, runs, choice, choose, now } = props;
  const info = pipeline.blocks.find((block) => block.id === choice.block);
  if (!info) return <NotThere choose={choose} text="This pipeline has no such block now." />;
  return (
    <PanelFrame
      steps={[toAll(choose), { label: 'Block' }]}
      title={info.title}
      tab={choice.tab}
      onTab={(tab) => choose({ tab })}
      tabs={[
        {
          id: 'overview',
          label: 'Overview',
          body: () => <BlockOverview pipeline={pipeline} runs={runs} info={info} now={now} />,
        },
        {
          id: 'runs',
          label: 'Runs',
          body: () => (
            <BlockRunsTable
              pipeline={pipeline}
              runs={runs}
              block={info.id}
              choose={choose}
              now={now}
            />
          ),
        },
        { id: 'settings', label: 'Settings', body: () => <BlockSettings info={info} /> },
        {
          id: 'code',
          label: 'Code',
          body: () => <CodeView file={{ name: info.title, content: info.code }} />,
        },
      ]}
    />
  );
}

function RunPanel(props: PanelProps) {
  const { pipeline, choice, choose, chosen, error, now } = props;
  if (!chosen) {
    if (!error) return <Loading />;
    return (
      <NotThere choose={choose} text={`Run ${choice.run} could not be read.`}>
        <Problem error={error} />
      </NotThere>
    );
  }
  const { run, blocks, detail } = chosen;
  const block = blocks.find((one) => one.id === choice.block);
  if (choice.block && block) {
    const info = pipeline.blocks.find((one) => one.id === block.id);
    const cell = { state: block.state, attempts: block.attempts.length };
    return (
      <PanelFrame
        steps={[
          toAll(choose),
          { label: runName(run), onClick: () => choose({ block: undefined }) },
          { label: block.title },
        ]}
        title={block.title}
        state={{ mark: markOfBlock(cell), word: blockWord(cell) }}
        actions={<Actions pipeline={pipeline} chosen={chosen} block={block} />}
        tab={choice.tab}
        onTab={(tab) => choose({ tab })}
        tabs={[
          {
            id: 'overview',
            label: 'Overview',
            body: () => (
              <CellOverview pipeline={pipeline} chosen={chosen} block={block} now={now} />
            ),
          },
          {
            id: 'details',
            label: 'Details',
            body: () => (
              <CellDetails
                pipeline={pipeline}
                chosen={chosen}
                block={block}
                info={info}
                now={now}
              />
            ),
          },
        ]}
      />
    );
  }
  const cells = blocks.map((one) => ({ ...one, attempts: one.attempts.length }));
  return (
    <PanelFrame
      steps={[toAll(choose), { label: `Run ${run.number}` }]}
      title={`${dayTitle(run.as_of)}, run ${run.number}`}
      state={{ mark: markOfRow({ ...run, cells }), word: runWord({ ...run, cells }) }}
      actions={<Actions pipeline={pipeline} chosen={chosen} />}
      tab={choice.tab}
      onTab={(tab) => choose({ tab })}
      tabs={[
        {
          id: 'blocks',
          label: 'Blocks',
          body: () => (
            <>
              {choice.block && (
                <Note>
                  The run of {shortDay(run.as_of)} did not have the block that was chosen.
                </Note>
              )}
              <RunBlocks pipeline={pipeline} chosen={chosen} choose={choose} now={now} />
            </>
          ),
        },
        {
          id: 'history',
          label: 'Who did what',
          body: () => <RunHistory detail={detail} zone={pipeline.timezone} />,
        },
        {
          id: 'details',
          label: 'Details',
          body: () => <RunDetails pipeline={pipeline} chosen={chosen} now={now} />,
        },
      ]}
    />
  );
}

/** The address asked for something that is not here. */
function NotThere(props: { text: string; choose: Choose; children?: ReactNode }) {
  return (
    <PanelFrame
      steps={[toAll(props.choose)]}
      title="Not found"
      onTab={() => undefined}
      tabs={[
        {
          id: 'overview',
          label: 'Overview',
          body: () => (
            <>
              <Note>{props.text}</Note>
              {props.children}
            </>
          ),
        },
      ]}
    />
  );
}

import { useMemo } from 'react';
import { useStyletron } from 'baseui';
import { useParams } from 'react-router-dom';

import { Loaded } from '../../components/layout';
import { Trail } from '../../shell/trail';
import { isUnfinished, useNow, usePipeline, useRuns } from '../hooks';
import { Card, LINE } from '../parts';
import { useChoice } from './choice';
import { settled, useChosenRun } from './chosen-run';
import { Heading } from './heading';
import { Left } from './left';
import { Notices } from './notices';
import { Panel } from './panel';
import { WIDE } from './ui';

import type { PipelineDetail, RunPage } from '../types';
import type { Choice, Choose } from './choice';

/** The central window of a pipeline: its runs at the left, what is chosen at the right. */
export function PipelinePage() {
  const { project = '', pipeline = '' } = useParams();
  // Another pipeline starts from nothing, without the runs of the one before.
  return <Window key={`${project}/${pipeline}`} project={project} pipeline={pipeline} />;
}

function Window({ project, pipeline }: { project: string; pipeline: string }) {
  const about = usePipeline(project, pipeline);
  const [choice, choose] = useChoice();
  const runs = useRuns(project, pipeline, choice.shown);
  return (
    <>
      <Trail
        steps={[
          { label: 'Pipelines', to: '/pipelines' },
          { label: about.data?.project_name ?? project, to: `/p/${project}` },
          { label: about.data?.name ?? pipeline },
        ]}
      />
      <Loaded query={about}>
        {(loaded) => (
          <>
            <Heading pipeline={loaded} />
            <Notices pipeline={loaded} />
            <Loaded query={runs}>
              {(page) => <Halves pipeline={loaded} page={page} choice={choice} choose={choose} />}
            </Loaded>
          </>
        )}
      </Loaded>
    </>
  );
}

function Halves(props: {
  pipeline: PipelineDetail;
  page: RunPage;
  choice: Choice;
  choose: Choose;
}) {
  const [css] = useStyletron();
  const { pipeline, page, choose } = props;
  const runs = useMemo(
    () => page.runs.map((run) => ({ ...run, cells: settled(run, run.cells) })),
    [page.runs]
  );
  // The Gantt always draws one run: the newest, until another one is chosen.
  const choice =
    props.choice.view === 'gantt' && props.choice.run === undefined
      ? { ...props.choice, run: runs[runs.length - 1]?.number }
      : props.choice;
  const { chosen, error } = useChosenRun(pipeline, choice.run, runs);

  const isMoving =
    runs.some((run) => isUnfinished(run.state)) ||
    (chosen !== undefined && isUnfinished(chosen.run.state));
  const { engine } = pipeline;
  const isDown = engine.state === 'down' && engine.since !== null;
  const clock = useNow(isMoving && !isDown);
  // Without news from Airflow, the time of what was going stands still.
  const now = isDown && engine.since ? new Date(engine.since).getTime() : clock;
  const shared = { pipeline, runs, choice, choose, chosen, error, now };

  return (
    <Card>
      <div
        className={css({
          display: 'grid',
          // Keeps its layers under the dialogs.
          isolation: 'isolate',
          gridTemplateColumns: 'minmax(0, 1fr)',
          [WIDE]: { gridTemplateColumns: '864px minmax(0, 1fr)', minHeight: '628px' },
        })}
      >
        <Left {...shared} />
        <section
          aria-label="What is chosen"
          className={css({
            position: 'relative',
            minWidth: 0,
            borderTop: `1px solid ${LINE}`,
            [WIDE]: { borderTop: '0', borderLeft: `1px solid ${LINE}` },
          })}
        >
          <div
            className={css({
              // Side by side, the left half gives the height and the panel scrolls inside it.
              [WIDE]: {
                position: 'absolute',
                top: 0,
                right: 0,
                bottom: 0,
                left: 0,
                display: 'flex',
                flexDirection: 'column',
              },
            })}
          >
            <Panel {...shared} hasMore={page.more} />
          </div>
        </section>
      </div>
    </Card>
  );
}

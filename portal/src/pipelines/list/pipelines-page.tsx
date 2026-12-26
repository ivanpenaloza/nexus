import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Link } from 'react-router-dom';

import { useProjects } from '../../api/hooks';
import { EmptyState, Loaded, PageHeader, Problem } from '../../components/layout';
import { usePipelines } from '../hooks';
import { Mark } from '../marks';
import { NewPipelineDialog } from '../new/new-pipeline-dialog';
import { EngineNotice, INK } from '../parts';
import { IS_IN, matching, ordered, useSearch } from './find';
import { PipelineCards } from './pipeline-cards';
import { PipelineTable } from './pipeline-table';
import { LINK } from './styles';
import { Toolbar } from './toolbar';
import { canEdit, summary } from './words';

import type { MarkName } from '../marks';
import type { EngineState, Pipelines } from '../types';

const ENGINE: Record<EngineState, { mark: MarkName; word: string }> = {
  ok: { mark: 'finished', word: 'Engine healthy' },
  degraded: { mark: 'warning', word: 'The engine needs a look' },
  down: { mark: 'failed', word: 'Airflow not answering' },
  off: { mark: 'stopped', word: 'No Airflow here' },
};

/** Every pipeline of the person's projects: how it goes, and what comes next. */
export function PipelinesPage() {
  const pipelines = usePipelines();
  const projects = useProjects();
  const [isCreating, setIsCreating] = useState(false);
  const { data } = pipelines;
  const canCreate = projects.data?.some((project) => project.role !== 'viewer') ?? false;
  const newPipeline = canCreate && (
    <Button onClick={() => setIsCreating(true)}>New pipeline</Button>
  );
  const seenAt = data?.engine.state === 'down' ? data.engine.since : null;

  return (
    <>
      <PageHeader
        title="Pipelines"
        lead={data?.pipelines.length ? summary(data.pipelines, data.now, seenAt) : undefined}
        actions={
          data && (
            <>
              <EngineLink state={data.engine.state} />
              {data.pipelines.length > 0 && newPipeline}
            </>
          )
        }
      />
      <Loaded query={pipelines}>
        {(loaded) => (
          <>
            {pipelines.error && <Problem error={pipelines.error} />}
            <EngineNotice engine={loaded.engine} />
            {loaded.pipelines.length ? (
              <Results {...loaded} seenAt={seenAt} />
            ) : (
              <EmptyState title="No pipelines yet" action={newPipeline || undefined}>
                A pipeline is a set of blocks that run in order, by hand or on a schedule: read the
                data, prepare it, score it, check the result.
                {!canCreate && ' An editor or owner of a project can create one.'}
              </EmptyState>
            )}
          </>
        )}
      </Loaded>
      {isCreating && <NewPipelineDialog onClose={() => setIsCreating(false)} />}
    </>
  );
}

function EngineLink({ state }: { state: EngineState }) {
  const [css] = useStyletron();
  return (
    <span
      className={css({
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        minHeight: '48px',
        paddingRight: '12px',
      })}
    >
      <Mark name={ENGINE[state].mark} />
      <Link to="/engine" className={css({ ...LINK, fontSize: '15px' })}>
        {ENGINE[state].word}
      </Link>
    </span>
  );
}

function Results({ pipelines, now, seenAt }: Pipelines & { seenAt: string | null }) {
  const [css] = useStyletron();
  const [search, setSearch] = useSearch();
  const candidates = matching(pipelines, search);
  const shown = ordered(candidates.filter(IS_IN[search.situation]), search);
  const view = { pipelines: shown, now, seenAt };
  return (
    <div className={css({ display: 'flex', flexDirection: 'column', gap: '16px' })}>
      {!pipelines.some(canEdit) && (
        <p className={css({ margin: 0, fontSize: '15px', lineHeight: '22px', color: INK.soft })}>
          You can look at every pipeline and run. Editors and owners start, pause and change them.
        </p>
      )}
      <Toolbar
        search={search}
        onChange={setSearch}
        all={pipelines}
        candidates={candidates}
        shown={shown.length}
      />
      <div>
        {!shown.length ? (
          <EmptyState title="No pipeline matches">
            Try fewer words, or clear the filters to see all of them.
          </EmptyState>
        ) : search.view === 'table' ? (
          <PipelineTable {...view} search={search} onChange={setSearch} />
        ) : (
          <PipelineCards {...view} />
        )}
      </div>
    </div>
  );
}

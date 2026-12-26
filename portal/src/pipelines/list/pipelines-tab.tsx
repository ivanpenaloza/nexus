import { useState } from 'react';
import { Button } from 'baseui/button';

import { EmptyState, Loaded } from '../../components/layout';
import { usePipelines } from '../hooks';
import { NewPipelineDialog } from '../new/new-pipeline-dialog';
import { EngineNotice } from '../parts';
import { PipelineCards } from './pipeline-cards';

import type { Project } from '../../api/types';

/** The pipelines of one project, inside its page. */
export function PipelinesTab({ project }: { project: Project }) {
  const all = usePipelines();
  const [isCreating, setIsCreating] = useState(false);
  const create = project.role !== 'viewer' && (
    <Button onClick={() => setIsCreating(true)}>New pipeline</Button>
  );
  return (
    <Loaded query={all}>
      {({ pipelines, engine, now }) => {
        const own = pipelines.filter((pipeline) => pipeline.project === project.key);
        return (
          <>
            <EngineNotice engine={engine} />
            {own.length ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
                  {create}
                </div>
                <PipelineCards
                  pipelines={own}
                  now={now}
                  seenAt={engine.state === 'down' ? engine.since : null}
                />
              </>
            ) : (
              <EmptyState title="No pipelines yet" action={create || undefined}>
                A pipeline scores, trains or evaluates by itself, at the time you choose.
              </EmptyState>
            )}
            {isCreating && (
              <NewPipelineDialog project={project.key} onClose={() => setIsCreating(false)} />
            )}
          </>
        );
      }}
    </Loaded>
  );
}

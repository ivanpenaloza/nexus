import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { useNavigate, useParams } from 'react-router-dom';

import { useModel, useProject } from '../api/hooks';
import { EmptyState, Loaded, PageHeader } from '../components/layout';
import { useProjectKey } from '../pages/use-project-key';
import { Trail } from '../shell/trail';
import { useProduction } from './hooks';
import { editorPath, modelPath } from './paths';
import { ProcessSteps } from './process-steps';
import { Months, Results } from './production/results';
import { Scores } from './production/scores';
import { Shift } from './production/shift';
import { VersionCard } from './production/version-card';

import type { Role } from '../api/types';
import type { Production } from './types';

/** The version that gives the scores: how good it is, how it is used, and what changed since. */
export function ProductionPage() {
  const projectKey = useProjectKey();
  const { model: modelKey = '' } = useParams();
  const navigate = useNavigate();
  const project = useProject(projectKey);
  const model = useModel(projectKey, modelKey);
  const production = useProduction(projectKey, modelKey);
  const role = project.data?.role ?? 'viewer';
  const train = role !== 'viewer' && (
    <Button onClick={() => navigate(editorPath(projectKey, modelKey))}>Train a model</Button>
  );
  return (
    <>
      <ProcessSteps project={projectKey} model={modelKey} here="production" />
      <Trail
        steps={[
          { label: 'Projects', to: '/' },
          { label: project.data?.name ?? projectKey, to: `/p/${projectKey}` },
          { label: model.data?.name ?? modelKey, to: modelPath(projectKey, modelKey) },
          { label: 'Production' },
        ]}
      />
      <PageHeader title="Production" lead={model.data?.name} actions={train || undefined} />
      <Loaded query={production}>
        {(loaded) =>
          loaded.versions.length ? (
            <Content project={projectKey} model={modelKey} role={role} production={loaded} />
          ) : (
            <EmptyState title="No versions yet" action={train || undefined}>
              Train the model and make a version of it. Here you choose which one gives the scores.
            </EmptyState>
          )
        }
      </Loaded>
    </>
  );
}

function Content(props: { project: string; model: string; role: Role; production: Production }) {
  const [css] = useStyletron();
  const { project, model, role, production } = props;
  const live = production.versions.find(({ version }) => version === production.live);
  const column = css({ display: 'grid', alignContent: 'start', gap: '16px', minWidth: 0 });
  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
        gap: '16px',
        '@media (max-width: 960px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
      })}
    >
      <div className={column}>
        <VersionCard {...props} />
        {live && <Results project={project} version={live} />}
        <Months project={project} production={production} />
      </div>
      <div className={column}>
        <Scores
          project={project}
          model={model}
          canEdit={role !== 'viewer'}
          production={production}
        />
        <Shift project={project} model={model} production={production} />
      </div>
    </div>
  );
}

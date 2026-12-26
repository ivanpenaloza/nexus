import { useParams } from 'react-router-dom';

import { useModel, useProject, useTrainingRuns } from '../api/hooks';
import { RecipeFinder } from '../compare/recipe/recipe-finder';
import { EmptyState, Loaded, PageHeader } from '../components/layout';
import { Trail } from '../shell/trail';
import { useProjectKey } from './use-project-key';

/** All the training runs of a model, in the recipe finder. */
export function RunsPage() {
  const projectKey = useProjectKey();
  const { model: modelKey = '' } = useParams();
  const project = useProject(projectKey);
  const model = useModel(projectKey, modelKey);
  const training = useTrainingRuns(projectKey, modelKey);
  return (
    <>
      <Trail
        steps={[
          { label: 'Projects', to: '/' },
          { label: project.data?.name ?? projectKey, to: `/p/${projectKey}` },
          { label: model.data?.name ?? modelKey, to: `/p/${projectKey}/models/${modelKey}` },
          { label: 'Recipe finder' },
        ]}
      />
      <PageHeader
        title="What makes a good run?"
        lead="Every line is a training run, from its settings on the left to its KPIs on the right. Drag along an axis to keep only some."
      />
      <Loaded query={training}>
        {({ connected, runs, kpis }) =>
          connected ? (
            <RecipeFinder runs={runs} kpis={kpis} />
          ) : (
            <EmptyState title="Not connected">
              This installation is not connected to a tool that records training, such as MLflow.
            </EmptyState>
          )
        }
      </Loaded>
    </>
  );
}

import { useTrainingRuns } from '../api/hooks';
import { Loaded } from '../components/layout';
import { TextLink } from '../components/text-link';
import { NothingToDraw } from './chart-panel';
import { byModel, versionsOf } from './versions';

import type { ReactNode } from 'react';
import type { TrainingRun, TrainingRuns } from '../api/types';
import type { Run } from './runs';
import type { ComparedVersion } from './versions';

export type TrainedVersion = ComparedVersion & { trained: TrainingRun };

/** Asks for the training runs of the models being compared, and draws a part for each model. */
export function WithTraining(props: {
  projectKey: string;
  runs: Run[];
  children: (model: string, versions: ComparedVersion[], training: TrainingRuns) => ReactNode;
}) {
  const models = byModel(versionsOf(props.runs));
  if (!models.length) {
    return <NothingToDraw>These evaluations do not say which version they measured.</NothingToDraw>;
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      {models.map(({ model, versions }) => (
        <OfModel key={model} {...props} model={model} versions={versions} />
      ))}
    </div>
  );
}

function OfModel(
  props: Parameters<typeof WithTraining>[0] & { model: string; versions: ComparedVersion[] }
) {
  const training = useTrainingRuns(props.projectKey, props.model);
  return (
    <Loaded query={training}>
      {(loaded) =>
        loaded.connected ? (
          props.children(props.model, props.versions, loaded)
        ) : (
          <NothingToDraw>
            This installation is not connected to a tool that records training, such as MLflow.
          </NothingToDraw>
        )
      }
    </Loaded>
  );
}

export function withRuns(versions: ComparedVersion[], training: TrainingRuns): TrainedVersion[] {
  return versions.flatMap((version) => {
    const trained = training.runs.find((run) => run.version === version.version);
    return trained ? { ...version, trained } : [];
  });
}

/** Names the versions of which nobody said which run made them. */
export function WithoutRun(props: {
  projectKey: string;
  versions: ComparedVersion[];
  trained: TrainedVersion[];
}) {
  const missing = props.versions.filter((v) => !props.trained.some((t) => t.key === v.key));
  if (!missing.length) return null;
  return (
    <NothingToDraw>
      Nexus does not know which training run made {missing.map((v) => v.label).join(', ')}. An
      editor can choose it{' '}
      <TextLink to={`/p/${props.projectKey}/models/${missing[0].model}`}>
        in the versions of the model
      </TextLink>
      .
    </NothingToDraw>
  );
}

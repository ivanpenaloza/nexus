import { useState } from 'react';
import { Button } from 'baseui/button';
import { useNavigate } from 'react-router-dom';

import { formatCount } from '../components/format';
import { EmptyState, Loaded, Problem, Section } from '../components/layout';
import { TextLink } from '../components/text-link';
import { Quiet } from '../data/bits';
import { isMoving, useOpenCode, useSetKind, useTrain, useTrainings, useWorkspace } from './hooks';
import { editorPath, modelPath } from './paths';
import { useChosen } from './trainings/chosen';
import { AucBars, ChosenCurves, ChosenSettings } from './trainings/compare-parts';
import { KindChoice, TrainButton } from './trainings/controls';
import { LongChoice } from './trainings/long';
import { Icon } from './trainings/icons';
import { NoFiles } from './trainings/no-files';
import { TrainingsTable } from './trainings/table';
import { useLong } from './trainings/use-long';

import type { ReactNode } from 'react';
import type { Model } from '../api/types';
import type { Training, Trainings, Workspace } from './types';

const AT_FIRST = 8;

type Props = { project: string; model: Model; canEdit: boolean };

/** The trainings of a model: the first thing on its page. */
export function TrainingsSection({ project, model, canEdit }: Props) {
  const workspace = useWorkspace(project, model.key);
  const trainings = useTrainings(project, model.key);
  const files = workspace.data;
  return (
    <Section
      title="Trainings"
      lead={files?.training_set ? recordsOf(files.training_set.rows) : undefined}
      action={
        files?.exists ? (
          <Actions {...{ project, model, canEdit, files }} all={trainings.data} />
        ) : null
      }
    >
      {workspace.error ? <Problem error={workspace.error} /> : null}
      {files && !files.exists && <NoFiles project={project} model={model.key} canEdit={canEdit} />}
      {files?.exists && files.why_not && <WhyNot why={files.why_not} />}
      <Loaded query={trainings}>
        {(found) => (
          <>
            {!found.record_answers && (
              <Said>MLflow does not answer, so only the trainings of the editor are here.</Said>
            )}
            {['editor', 'record'].every((s) => found.trainings.some((t) => t.source === s)) && (
              <Quiet>
                The trainings from MLflow learned from other records, so do not compare their AUC
                with the others.
              </Quiet>
            )}
            {found.trainings.length > 0 ? (
              <List {...{ project, model, canEdit, found }} />
            ) : files?.exists ? (
              <EmptyState title="No trainings yet">
                Press Train to see how good the model of these files is. Nothing goes to production
                by itself.
              </EmptyState>
            ) : null}
          </>
        )}
      </Loaded>
    </Section>
  );
}

const recordsOf = (rows: { train: number; validation: number }) =>
  `Training data: ${formatCount(rows.train)} records. Validation data: ${formatCount(rows.validation)} records.`;

function Said({ children }: { children: ReactNode }) {
  return (
    <p role="status" style={{ marginTop: 0 }}>
      <Quiet>{children}</Quiet>
    </p>
  );
}

const WhyNot = ({ why }: { why: string }) => <Said>It cannot train now. {why}</Said>;

function Actions(props: Props & { files: Workspace; all: Trainings | undefined }) {
  const { project, model, canEdit, files } = props;
  const navigate = useNavigate();
  const setKind = useSetKind(project, model.key);
  const train = useTrain(project, model.key);
  const long = useLong(project, model.key, props.all);
  const ours = props.all?.trainings.filter((t) => t.source === 'editor') ?? [];
  const isBusy = ours.some(isMoving) || train.isPending;
  const cannotTrain = isBusy || setKind.isPending || files.why_not !== null;
  return (
    <div style={{ display: 'grid', justifyItems: 'end', gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
        <Button
          kind="secondary"
          startEnhancer={<Icon name="code" />}
          onClick={() => navigate(editorPath(project, model.key))}
        >
          {canEdit ? 'Open the editor' : 'See the files'}
        </Button>
        {canEdit && (
          <>
            <KindChoice
              kind={files.kind}
              isDisabled={isBusy || setKind.isPending}
              onChoose={(kind) => setKind.mutate({ kind })}
            />
            <TrainButton
              hasTrained={ours.length > 0}
              isStarting={train.isPending}
              isDisabled={cannotTrain}
              onPress={() =>
                train.mutate({ long: long.isLong }, { onSuccess: () => long.say(false) })
              }
            />
          </>
        )}
      </div>
      {canEdit && long.isOffered && (
        <LongChoice isLong={long.isLong} isDisabled={cannotTrain} onSay={long.say} />
      )}
      {setKind.error ? <Problem error={setKind.error} /> : null}
      {train.error ? <Problem error={train.error} /> : null}
    </div>
  );
}

function List({ project, model, canEdit, found }: Props & { found: Trainings }) {
  const [isAll, setIsAll] = useState(false);
  const chosen = useChosen(found.trainings);
  const rows = isAll ? found.trainings : found.trainings.slice(0, AT_FIRST);
  const hasRuns = found.trainings.some((t) => t.source === 'record');
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <TrainingsTable
        trainings={rows}
        settings={found.settings}
        chosen={chosen}
        actions={
          canEdit
            ? (training) => <RowActions {...{ project, training }} model={model.key} />
            : undefined
        }
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
        {found.trainings.length > AT_FIRST && (
          <Button kind="secondary" size="compact" onClick={() => setIsAll(!isAll)}>
            {isAll ? 'Show only the newest' : `Show all ${found.trainings.length}`}
          </Button>
        )}
        {hasRuns && (
          <TextLink to={`${modelPath(project, model.key)}/runs`}>
            Find a good recipe in all the training runs
          </TextLink>
        )}
      </div>
      {chosen.trainings.length > 0 && (
        <>
          <ChosenCurves project={project} model={model.key} trainings={chosen.trainings} />
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(440px, 100%), 1fr))',
              gap: 16,
            }}
          >
            <AucBars trainings={chosen.trainings} />
            <ChosenSettings trainings={chosen.trainings} />
          </div>
        </>
      )}
    </div>
  );
}

function RowActions(props: { project: string; model: string; training: Training }) {
  const { project, model, training } = props;
  const navigate = useNavigate();
  const openCode = useOpenCode(project, model);
  if (isMoving(training)) {
    return (
      <Button
        kind="tertiary"
        size="compact"
        onClick={() => navigate(editorPath(project, model, training.key, 'train'))}
      >
        See it train
      </Button>
    );
  }
  return (
    <span style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
      {training.source === 'editor' && (
        <Button
          kind="tertiary"
          size="compact"
          isLoading={openCode.isPending}
          onClick={() =>
            openCode.mutate(
              { training: training.key },
              {
                onSuccess: ({ undo }) =>
                  navigate(editorPath(project, model, training.key), {
                    state: { codeOf: training.name, undo },
                  }),
              }
            )
          }
        >
          Open code
        </Button>
      )}
      {training.version === null && (
        <span title={training.no_version ?? undefined}>
          <Button
            kind="secondary"
            size="compact"
            disabled={training.no_version !== null}
            onClick={() => navigate(editorPath(project, model, training.key, 'version'))}
          >
            Make version
          </Button>
        </span>
      )}
      {openCode.error ? <Problem error={openCode.error} /> : null}
    </span>
  );
}

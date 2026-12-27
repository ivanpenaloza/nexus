import { useState } from 'react';
import { Button } from 'baseui/button';
import { Checkbox } from 'baseui/checkbox';
import { FormControl } from 'baseui/form-control';
import { Select } from 'baseui/select';
import { Textarea } from 'baseui/textarea';
import { useNavigate, useParams } from 'react-router-dom';

import {
  useAddVersion,
  useCatalog,
  useEvaluations,
  useModel,
  useProject,
  useSetStage,
  useSetTrainingRun,
  useTrainingRuns,
} from '../api/hooks';
import { DataTable } from '../components/data-table';
import { FormDialog } from '../components/form-dialog';
import { formatDate } from '../components/format';
import { EmptyState, Loaded, PageHeader, Problem, Section } from '../components/layout';
import { STAGE_LABELS, StageTag } from '../components/tags';
import { ShareButton } from '../sharing/share-button';
import { Trail } from '../shell/trail';
import { evaluationColumns } from './evaluation-columns';
import { useProjectKey } from './use-project-key';

import type { Evaluation, Model, ModelVersion, Stage, TrainingRun } from '../api/types';
import type { Column } from '../components/data-table';

const STAGE_OPTIONS = (Object.keys(STAGE_LABELS) as Stage[]).map((id) => ({
  id,
  label: STAGE_LABELS[id],
}));

export function ModelPage() {
  const projectKey = useProjectKey();
  const { model: modelKey = '' } = useParams();
  const project = useProject(projectKey);
  const model = useModel(projectKey, modelKey);
  const catalog = useCatalog();
  const role = project.data?.role ?? 'viewer';
  const typeLabel =
    catalog.data?.find((t) => t.name === model.data?.model_type)?.label ?? model.data?.model_type;

  return (
    <>
      <Trail
        steps={[
          { label: 'Projects', to: '/' },
          { label: project.data?.name ?? projectKey, to: `/p/${projectKey}` },
          { label: model.data?.name ?? modelKey },
        ]}
      />
      <Loaded query={model}>
        {(loaded) => (
          <>
            <PageHeader
              title={loaded.name}
              lead={[typeLabel, loaded.description].filter(Boolean).join('. ')}
              actions={
                <ShareButton
                  project={project.data}
                  what={{ kind: 'model', model: loaded.key, name: loaded.name, about: '' }}
                />
              }
            />
            <Versions project={projectKey} model={loaded} role={role} />
            <ModelEvaluations project={projectKey} model={loaded} canEdit={role !== 'viewer'} />
          </>
        )}
      </Loaded>
    </>
  );
}

function Versions(props: { project: string; model: Model; role: string }) {
  const { project, model, role } = props;
  const setStage = useSetStage(project, model.key);
  const setRun = useSetTrainingRun(project, model.key);
  const navigate = useNavigate();
  const training = useTrainingRuns(project, model.key).data;
  const [isAdding, setIsAdding] = useState(false);
  const isOwner = role === 'owner';

  const columns: Column<ModelVersion>[] = [
    { header: 'Version', cell: (v) => `v${v.version}`, narrow: true },
    {
      header: 'Stage',
      narrow: !isOwner,
      cell: (v) =>
        isOwner ? (
          <Select
            id={`stage-v${v.version}`}
            aria-label={`Stage of version ${v.version}`}
            size="compact"
            options={STAGE_OPTIONS}
            value={STAGE_OPTIONS.filter((o) => o.id === v.stage)}
            onChange={({ value }) => {
              const stage = value[0]?.id as Stage | undefined;
              if (stage && stage !== v.stage) setStage.mutate({ version: v.version, stage });
            }}
            clearable={false}
            searchable={false}
            overrides={{ Root: { style: { maxWidth: '200px' } } }}
          />
        ) : (
          <StageTag stage={v.stage} />
        ),
    },
    { header: 'Notes', cell: (v) => v.notes || '—' },
    // Without a tool that records training there is nothing to choose from.
    ...(training?.connected
      ? [
          {
            header: 'Training run',
            cell: (v: ModelVersion) => (
              <TrainingRunCell
                version={v}
                runs={training.runs}
                onPick={
                  role === 'viewer'
                    ? undefined
                    : (run) => setRun.mutate({ version: v.version, run })
                }
              />
            ),
          },
        ]
      : []),
    // Who made each one is not part of what is shared.
    ...(model.versions.some((v) => v.created_by)
      ? [{ header: 'Added by', cell: (v: ModelVersion) => v.created_by, narrow: true }]
      : []),
    { header: 'Added', cell: (v) => formatDate(v.created_at), narrow: true },
  ];

  return (
    <Section
      title="Versions"
      lead={
        isOwner
          ? 'Each retraining is a new version. Putting a version in production retires the one that was there; every change of stage is recorded in the project activity.'
          : 'Each retraining is a new version. Only a project owner can change a stage.'
      }
    >
      {setStage.error ? <Problem error={setStage.error} /> : null}
      {setRun.error ? <Problem error={setRun.error} /> : null}
      <DataTable
        caption="Versions"
        columns={columns}
        rows={[...model.versions].reverse()}
        rowKey={(v) => v.version}
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 16 }}>
        {role !== 'viewer' && (
          <Button kind="secondary" onClick={() => setIsAdding(true)}>
            Add version
          </Button>
        )}
        {training && training.runs.length > 0 && (
          <Button
            kind="secondary"
            onClick={() => navigate(`/p/${project}/models/${model.key}/runs`)}
          >
            Find a good recipe in {training.runs.length} training runs
          </Button>
        )}
      </div>
      {isAdding && (
        <AddVersionDialog project={project} model={model.key} onClose={() => setIsAdding(false)} />
      )}
    </Section>
  );
}

/** The run that made a version. Editors choose among those that made no other version. */
function TrainingRunCell(props: {
  version: ModelVersion;
  runs: TrainingRun[];
  onPick: ((run: string | null) => void) | undefined;
}) {
  const { version, runs, onPick } = props;
  const chosen = version.training_run;
  const name = runs.find((run) => run.id === chosen)?.name ?? (chosen ? 'No longer there' : '—');
  if (!onPick) return <>{name}</>;
  const options = runs
    .filter((run) => run.version === null || run.id === chosen)
    .map((run) => ({ id: run.id, label: run.name }));
  return (
    <Select
      aria-label={`Training run of version ${version.version}`}
      size="compact"
      options={options}
      value={chosen ? [{ id: chosen, label: name }] : []}
      placeholder="Choose a run"
      onChange={({ value }) => {
        const run = (value[0]?.id as string | undefined) ?? null;
        if (run !== chosen) onPick(run);
      }}
      overrides={{ Root: { style: { minWidth: '160px', maxWidth: '240px' } } }}
    />
  );
}

function AddVersionDialog(props: { project: string; model: string; onClose: () => void }) {
  const add = useAddVersion(props.project, props.model);
  const [notes, setNotes] = useState('');
  return (
    <FormDialog
      title="Add version"
      submitLabel="Add version"
      isSaving={add.isPending}
      error={add.error}
      onSubmit={() => add.mutate(notes, { onSuccess: props.onClose })}
      onClose={props.onClose}
    >
      <FormControl label="What changed (optional)">
        <Textarea
          id="version-notes"
          value={notes}
          onChange={(event) => setNotes(event.currentTarget.value)}
          placeholder="e.g. Retrained with data to December 2026"
          rows={3}
          autoFocus
        />
      </FormControl>
    </FormDialog>
  );
}

function ModelEvaluations(props: { project: string; model: Model; canEdit: boolean }) {
  const { project, model, canEdit } = props;
  const navigate = useNavigate();
  const evaluations = useEvaluations(project, model.key);
  const [chosen, setChosen] = useState<number[]>([]);
  const start = canEdit && (
    <Button onClick={() => navigate(`/p/${project}/evaluations/new?model=${model.key}`)}>
      New evaluation
    </Button>
  );

  const toggle = (id: number) =>
    setChosen((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  const columns: Column<Evaluation>[] = [
    {
      header: 'Compare',
      narrow: true,
      cell: (e) => (
        <Checkbox
          checked={chosen.includes(e.id)}
          disabled={e.status !== 'succeeded'}
          onChange={() => toggle(e.id)}
          aria-label={`Compare ${e.name}`}
        />
      ),
    },
    ...evaluationColumns(project, false),
  ];

  return (
    <Section title="Evaluations">
      <Loaded query={evaluations}>
        {(rows) =>
          rows.length ? (
            <>
              <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
                {start}
                <Button
                  kind="secondary"
                  disabled={chosen.length < 2}
                  onClick={() => navigate(`/p/${project}/compare?ids=${chosen.join(',')}`)}
                >
                  {chosen.length < 2 ? 'Tick two or more to compare' : `Compare ${chosen.length}`}
                </Button>
              </div>
              <DataTable
                caption="Evaluations of this model"
                columns={columns}
                rows={rows}
                rowKey={(e) => e.id}
              />
            </>
          ) : (
            <EmptyState title="Not evaluated yet" action={start || undefined}>
              Upload a file of scored records (the model's predictions next to what really happened)
              to get this model's KPIs, charts and map.
            </EmptyState>
          )
        }
      </Loaded>
    </Section>
  );
}

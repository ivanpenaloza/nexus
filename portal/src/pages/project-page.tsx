import { useEffect, useState } from 'react';
import { Button } from 'baseui/button';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Select } from 'baseui/select';
import { Tab, Tabs } from 'baseui/tabs-motion';
import { Textarea } from 'baseui/textarea';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useApi } from '../api/api-context';
import {
  useActivity,
  useCatalog,
  useEvaluations,
  useMembers,
  useModels,
  useProject,
  useRegisterModel,
  useRemoveMember,
  useSetMember,
} from '../api/hooks';
import { SavedComparisons } from '../compare/saved-comparisons';
import { useTicks } from '../compare/use-ticks';
import { DataTable } from '../components/data-table';
import { FormDialog } from '../components/form-dialog';
import { formatDate, KEY_PATTERN, toKey } from '../components/format';
import { EmptyState, Loaded, PageHeader, Problem } from '../components/layout';
import { SampleTag, StageTag } from '../components/tags';
import { TextLink } from '../components/text-link';
import { DataTab } from '../data/data-tab';
import { systemPath } from '../making/paths';
import { ProcessSteps } from '../making/process-steps';
import { PipelinesTab } from '../pipelines/list/pipelines-tab';
import { useOpenShare } from '../sharing/open-share';
import { ShareButton } from '../sharing/share-button';
import { SharedFromProject } from '../sharing/shared-from-project';
import { Trail } from '../shell/trail';
import { MapsTab } from '../tools/maps/maps-tab';
import { evaluationColumns } from './evaluation-columns';
import { useProjectKey } from './use-project-key';

import type { Activity, Member, Model, Project, Role } from '../api/types';
import type { Column } from '../components/data-table';

const TABS = ['models', 'evaluations', 'data', 'pipelines', 'map', 'people', 'activity'] as const;
/** These stay private when a project is shared. */
const PRIVATE_TABS = ['data', 'pipelines', 'people', 'activity'];
const ROLE_OPTIONS: { id: Role; label: string }[] = [
  { id: 'viewer', label: 'Viewer: can see everything except single records' },
  { id: 'editor', label: 'Editor: can register models and run evaluations' },
  { id: 'owner', label: 'Owner: can also manage people and stages' },
];
const ROLE_LABELS: Record<Role, string> = { viewer: 'Viewer', editor: 'Editor', owner: 'Owner' };

/** Draws again when a font arrives: the line under the tabs is placed by their width. */
function useRedrawWhenFontsLoad() {
  const [, setLoads] = useState(0);
  useEffect(() => {
    const redraw = () => setLoads((n) => n + 1);
    document.fonts?.addEventListener('loadingdone', redraw);
    return () => document.fonts?.removeEventListener('loadingdone', redraw);
  }, []);
}

export function ProjectPage() {
  useRedrawWhenFontsLoad();
  const key = useProjectKey();
  const project = useProject(key);
  const [params, setParams] = useSearchParams();
  const isShared = useOpenShare() !== undefined;
  const tabs = isShared ? TABS.filter((t) => !PRIVATE_TABS.includes(t)) : TABS;
  const tab = tabs.find((t) => t === params.get('tab')) ?? 'models';

  return (
    <>
      {!isShared && <ProcessSteps project={key} />}
      <Trail steps={[{ label: 'Projects', to: '/' }, { label: project.data?.name ?? key }]} />
      <Loaded query={project}>
        {(loaded) => (
          <>
            <PageHeader
              title={loaded.name}
              lead={
                <>
                  {loaded.description}
                  {!isShared && (
                    <>
                      {' '}
                      <TextLink to={systemPath(key)}>See the whole system</TextLink>
                    </>
                  )}
                </>
              }
              actions={
                <>
                  {loaded.is_sample && <SampleTag />}
                  <ShareButton
                    label="Share project"
                    project={loaded}
                    what={{ kind: 'project', name: loaded.name, about: '' }}
                  />
                </>
              }
            />
            <Tabs
              activeKey={tab}
              onChange={({ activeKey }) => setParams({ tab: String(activeKey) }, { replace: true })}
              activateOnFocus
            >
              <Tab key="models" title={`Models (${loaded.models})`}>
                <ModelsTab project={loaded} />
              </Tab>
              <Tab key="evaluations" title={`Evaluations (${loaded.evaluations})`}>
                <EvaluationsTab project={loaded} />
              </Tab>
              {!isShared && (
                <Tab key="data" title="Data">
                  <DataTab project={loaded} />
                </Tab>
              )}
              {!isShared && (
                <Tab key="pipelines" title="Pipelines">
                  <PipelinesTab project={loaded} />
                </Tab>
              )}
              <Tab
                key="map"
                title="Maps"
                overrides={{ TabPanel: { style: { paddingLeft: 0, paddingRight: 0 } } }}
              >
                <MapsTab project={loaded} />
              </Tab>
              {!isShared && (
                <Tab key="people" title="People">
                  <PeopleTab project={loaded} />
                </Tab>
              )}
              {!isShared && (
                <Tab key="activity" title="Activity">
                  <ActivityTab project={loaded} />
                </Tab>
              )}
            </Tabs>
          </>
        )}
      </Loaded>
    </>
  );
}

const canEdit = (project: Project) => project.role !== 'viewer';

function TabActions({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginBottom: 16 }}>
      {children}
    </div>
  );
}

// --- Models ---------------------------------------------------------------------------

function latestStage(model: Model) {
  const inProduction = model.versions.find((v) => v.stage === 'production');
  return inProduction ?? model.versions[model.versions.length - 1];
}

function ModelsTab({ project }: { project: Project }) {
  const models = useModels(project.key);
  const catalog = useCatalog();
  const [isRegistering, setIsRegistering] = useState(false);
  const typeLabel = (name: string) => catalog.data?.find((t) => t.name === name)?.label ?? name;
  const register = canEdit(project) && (
    <Button onClick={() => setIsRegistering(true)}>Register model</Button>
  );

  const columns: Column<Model>[] = [
    {
      header: 'Model',
      cell: (m) => <TextLink to={`/p/${project.key}/models/${m.key}`}>{m.name}</TextLink>,
    },
    { header: 'Type', cell: (m) => typeLabel(m.model_type) },
    { header: 'What it predicts', cell: (m) => m.description || '—' },
    { header: 'Versions', cell: (m) => m.versions.length, align: 'right', narrow: true },
    {
      header: 'Stage',
      cell: (m) => {
        const version = latestStage(m);
        return version ? <StageTag stage={version.stage} /> : '—';
      },
      narrow: true,
    },
    { header: 'Registered', cell: (m) => formatDate(m.created_at), narrow: true },
  ];

  return (
    <>
      <Loaded query={models}>
        {(rows) =>
          rows.length ? (
            <>
              <TabActions>{register}</TabActions>
              <DataTable caption="Models" columns={columns} rows={rows} rowKey={(m) => m.key} />
            </>
          ) : (
            <EmptyState title="No models yet" action={register || undefined}>
              Register a model to say what it is called and what kind of prediction it makes. Nexus
              then knows which KPIs and charts apply to it. The model itself stays where it was
              built; Nexus evaluates its scored records.
            </EmptyState>
          )
        }
      </Loaded>
      {isRegistering && (
        <RegisterModelDialog project={project.key} onClose={() => setIsRegistering(false)} />
      )}
    </>
  );
}

function RegisterModelDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const navigate = useNavigate();
  const catalog = useCatalog();
  const register = useRegisterModel(project);
  const [name, setName] = useState('');
  const [key, setKey] = useState<string>();
  const [modelType, setModelType] = useState<string>();
  const [description, setDescription] = useState('');
  const identifier = key ?? toKey(name);
  const identifierProblem =
    identifier && !KEY_PATTERN.test(identifier)
      ? 'Use lower-case letters, digits and hyphens; start and end with a letter or digit.'
      : undefined;
  const options = (catalog.data ?? []).map((t) => ({ id: t.name, label: t.label }));
  const chosen = catalog.data?.find((t) => t.name === modelType);

  const handleSubmit = () =>
    register.mutate(
      { key: identifier, name: name.trim(), model_type: modelType!, description },
      { onSuccess: (model) => navigate(`/p/${project}/models/${model.key}`) }
    );

  return (
    <FormDialog
      title="Register model"
      submitLabel="Register model"
      isSaving={register.isPending}
      error={register.error}
      canSubmit={Boolean(name.trim() && identifier && !identifierProblem && modelType)}
      onSubmit={handleSubmit}
      onClose={onClose}
    >
      <FormControl label="Name">
        <Input
          id="model-name"
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          placeholder="e.g. Probability of default, credit cards"
          autoFocus
        />
      </FormControl>
      <FormControl
        label="Identifier"
        caption="Appears in addresses. It cannot be changed later."
        error={identifierProblem}
      >
        <Input
          id="model-key"
          value={identifier}
          onChange={(event) => setKey(event.currentTarget.value)}
          error={Boolean(identifierProblem)}
        />
      </FormControl>
      <FormControl
        label="Kind of prediction"
        caption={
          chosen
            ? `KPIs: ${chosen.kpis.map((k) => k.label).join(', ')}.`
            : 'Decides which KPIs and charts the model gets.'
        }
      >
        <Select
          id="model-type"
          options={options}
          value={options.filter((o) => o.id === modelType)}
          onChange={({ value }) => setModelType(value[0]?.id as string | undefined)}
          isLoading={catalog.isPending}
          clearable={false}
          searchable={false}
          placeholder="Choose one"
        />
      </FormControl>
      <FormControl label="What it predicts (optional)">
        <Textarea
          id="model-description"
          value={description}
          onChange={(event) => setDescription(event.currentTarget.value)}
          rows={2}
        />
      </FormControl>
    </FormDialog>
  );
}

// --- Evaluations ------------------------------------------------------------------------

function EvaluationsTab({ project }: { project: Project }) {
  const navigate = useNavigate();
  const evaluations = useEvaluations(project.key);
  const ticks = useTicks(project.key);
  const start = canEdit(project) && project.models > 0 && (
    <Button onClick={() => navigate(`/p/${project.key}/evaluations/new`)}>New evaluation</Button>
  );
  return (
    <Loaded query={evaluations}>
      {(rows) =>
        rows.length ? (
          <>
            <SavedComparisons project={project} />
            <TabActions>
              {ticks.button}
              {start}
            </TabActions>
            <DataTable
              caption="Evaluations"
              columns={[ticks.column, ...evaluationColumns(project.key, true)]}
              rows={rows}
              rowKey={(e) => e.id}
            />
          </>
        ) : (
          <EmptyState title="No evaluations yet" action={start || undefined}>
            {project.models > 0
              ? 'An evaluation measures a model on a file of scored records and gives you its KPIs, charts and, when the records have coordinates, a map.'
              : 'Register a model first. Then you can evaluate it on a file of scored records.'}
          </EmptyState>
        )
      }
    </Loaded>
  );
}

// --- People -----------------------------------------------------------------------------

function PeopleTab({ project }: { project: Project }) {
  const { email: me } = useApi();
  const members = useMembers(project.key);
  const remove = useRemoveMember(project.key);
  const [isAdding, setIsAdding] = useState(false);
  const isOwner = project.role === 'owner';

  const columns: Column<Member>[] = [
    { header: 'Email', cell: (m) => (m.email === me ? `${m.email} (you)` : m.email) },
    { header: 'Role', cell: (m) => ROLE_LABELS[m.role] },
    ...(isOwner
      ? [
          {
            header: 'Remove',
            narrow: true,
            cell: (m: Member) => (
              <Button
                kind="tertiary"
                size="mini"
                onClick={() => remove.mutate(m.email)}
                aria-label={`Remove ${m.email}`}
              >
                Remove
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      {isOwner && (
        <TabActions>
          <Button onClick={() => setIsAdding(true)}>Add person</Button>
        </TabActions>
      )}
      {remove.error ? <Problem error={remove.error} /> : null}
      <Loaded query={members}>
        {(rows) => (
          <DataTable caption="People" columns={columns} rows={rows} rowKey={(m) => m.email} />
        )}
      </Loaded>
      {isOwner && <SharedFromProject project={project.key} />}
      {isAdding && <AddPersonDialog project={project.key} onClose={() => setIsAdding(false)} />}
    </>
  );
}

function AddPersonDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const setMember = useSetMember(project);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  return (
    <FormDialog
      title="Add person"
      submitLabel="Add person"
      isSaving={setMember.isPending}
      error={setMember.error}
      canSubmit={Boolean(email.trim())}
      onSubmit={() => setMember.mutate({ email: email.trim(), role }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <FormControl label="Email" caption="The one they log in with. They need an account first.">
        <Input
          id="member-email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
          autoFocus
        />
      </FormControl>
      <FormControl label="Role">
        <Select
          id="member-role"
          options={ROLE_OPTIONS}
          value={ROLE_OPTIONS.filter((o) => o.id === role)}
          onChange={({ value }) => setRole((value[0]?.id as Role | undefined) ?? 'viewer')}
          clearable={false}
          searchable={false}
        />
      </FormControl>
    </FormDialog>
  );
}

// --- Activity ---------------------------------------------------------------------------

const ACTIONS: Record<string, string> = {
  'project.created': 'Created the project',
  'project.updated': 'Changed the project',
  'member.set': 'Set the role of',
  'member.removed': 'Removed',
  'model.registered': 'Registered model',
  'model.version-added': 'Added version',
  'model.stage-changed': 'Changed the stage of',
  'file.uploaded': 'Uploaded file',
  'evaluation.started': 'Started evaluation',
  'evaluation.succeeded': 'Evaluation finished:',
  'evaluation.failed': 'Evaluation failed:',
  'tool.added': 'Added the map',
  'tool.changed': 'Changed the map',
  'tool.removed': 'Removed the map',
  'records.opened': 'Opened single records of',
  'table.created': 'Created the table',
  'table.file-uploaded': 'Uploaded a file to',
  'table.rules-changed': 'Changed the rules of',
  'code.created': 'Created the files of',
  'code.changed': 'Changed the files of',
  'code.file-added': 'Added a file to',
  'code.folder-added': 'Added a folder to',
  'code.moved': 'Moved files of',
  'code.removed': 'Deleted files of',
  'code.restored': 'Brought back files of',
  'code.kind-chosen': 'Chose the kind of model of',
  'code.opened': 'Opened the files of a training of',
  'code.vscode-opened': 'Opened VS Code for',
  'training.started': 'Trained',
  'training.stopped': 'Stopped the training of',
  'training.resumed': 'Went on, after an interruption, with the training of',
  'version.asked': 'Asked for a version from',
  'production.asked': 'Asked to put in production',
  'scoring.started': 'Scored all customers with',
  'customer.scored': 'Asked for the score of a customer from',
  'table.features-changed': 'Changed the features of',
  'model.training-run-set': 'Chose the training run of',
  'comparison.saved': 'Saved the comparison',
  'comparison.changed': 'Changed the comparison',
  'comparison.removed': 'Removed the comparison',
  'pipeline.published': 'Published the pipeline',
  'pipeline.paused': 'Paused the pipeline',
  'pipeline.turned-on': 'Turned on the pipeline',
  'pipeline.schedule-changed': 'Changed the time of',
  'run.started': 'Started',
  'run.succeeded': 'Run finished:',
  'run.failed': 'Run failed:',
  'run.stopped': 'Run ended, stopped:',
  'run.stopped-by-hand': 'Stopped',
  'run.again': 'Ran again',
  'run.marked': 'Marked',
  'past-days.started': 'Asked for',
  'past-days.paused': 'Paused the past days of',
  'past-days.resumed': 'Went on with the past days of',
  'past-days.stopped': 'Stopped the past days of',
  'share.started': 'Made a link to share',
  'share.link-on': 'Let anyone with the link see',
  'share.link-off': 'Let only the chosen people see',
  'share.updated': 'Shared the changes of',
  'share.link-replaced': 'Made a new link to',
  'share.person-added': 'Shared',
  'share.person-removed': 'Stopped sharing',
  'share.stopped': 'Stopped sharing',
};

function describeDetail(line: Activity): string {
  const { before, after, role, rows, areas, run, email } = line.detail;
  if (before && after) return `${String(before)} → ${String(after)}`;
  if (role) return `to ${String(role)}`;
  if (email) return `with ${String(email)}`;
  if (rows) return `${Number(rows).toLocaleString('en-US')} rows`;
  if (run) return `→ ${String(run)}`;
  if (areas) return `(areas: ${String(areas)})`;
  return '';
}

const ACTIVITY_COLUMNS: Column<Activity>[] = [
  { header: 'When', cell: (a) => formatDate(a.at), narrow: true },
  { header: 'Who', cell: (a) => a.user_name, narrow: true },
  {
    header: 'What',
    cell: (a) => `${ACTIONS[a.action] ?? a.action} ${a.target} ${describeDetail(a)}`.trim(),
  },
];

function ActivityTab({ project }: { project: Project }) {
  const activity = useActivity(project.key);
  return (
    <Loaded query={activity}>
      {(rows) => (
        <DataTable caption="Activity" columns={ACTIVITY_COLUMNS} rows={rows} rowKey={(a) => a.id} />
      )}
    </Loaded>
  );
}

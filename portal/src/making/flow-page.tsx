import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from 'baseui/button';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useModels, useProject } from '../api/hooks';
import { EmptyState, Loaded, PageHeader, Problem } from '../components/layout';
import { TextLink } from '../components/text-link';
import { Quiet } from '../data/bits';
import { Problem as TableProblem } from '../data/board';
import { Help, SelectField } from '../data/fields';
import { usePrepareTrainingSet, useTableDetails, useTables } from '../data/hooks';
import { NewGoldDialog } from '../data/new-gold-dialog';
import { dataPath, tablePath } from '../data/paths';
import { useProjectKey } from '../pages/use-project-key';
import { pipelinePath } from '../pipelines/paths';
import { Trail } from '../shell/trail';
import {
  choiceOf,
  featuresOf,
  goldSettings,
  problemOf,
  sameFeatures,
  sameSet,
  settingsWith,
  USUAL,
} from './flow/choice';
import { Details } from './flow/details';
import { Drawing } from './flow/drawing';
import {
  aboutFeature,
  aboutOutcome,
  aboutSource,
  aboutSplit,
  aboutStore,
  isBehind,
} from './flow/words';
import { useChangeGoldTable } from './hooks';
import { editorPath } from './paths';
import { ProcessSteps } from './process-steps';

import type { Model } from '../api/types';
import type { Split, Table, TableDetail, TrainingSetIn } from '../data/types';
import type { Choice } from './flow/choice';

/** The data and the features of a model, from the files to the training set, in one screen. */
export function FlowPage() {
  const project = useProjectKey();
  const about = useProject(project);
  const tables = useTables(project);
  const models = useModels(project);
  const [params, setParams] = useSearchParams();
  const [isCreating, setIsCreating] = useState(false);
  const canEdit = (about.data?.role ?? 'viewer') !== 'viewer';

  const all = tables.data?.tables ?? [];
  const setOf = (key: string | undefined) => all.find((one) => one.model && one.model === key);
  const model =
    models.data?.find(({ key }) => key === params.get('model')) ??
    models.data?.find(({ key }) => setOf(key)) ??
    models.data?.[0];
  const training = setOf(model?.key);
  const golds = all.filter(({ kind }) => kind === 'shared');
  const gold =
    golds.find(({ key }) => key === params.get('table')) ??
    golds.find(({ key }) => training?.sources.some((source) => source.key === key)) ??
    golds[0];
  const choose = (name: 'model' | 'table') => (key: string | null) => {
    const next = new URLSearchParams(params);
    if (name === 'model') next.delete('table');
    next.set(name, key ?? '');
    setParams(next, { replace: true });
  };
  const toData = <TextLink to={dataPath(project)}>Open the Data tab</TextLink>;

  return (
    <>
      <ProcessSteps project={project} model={model?.key} here="data" />
      <Trail
        steps={[
          { label: 'Projects', to: '/' },
          { label: about.data?.name ?? project, to: `/p/${project}` },
          { label: 'Data and features' },
        ]}
      />
      <Loaded
        query={{
          ...tables,
          data: models.data && tables.data,
          error: tables.error ?? models.error,
          isPending: !tables.error && !models.error,
        }}
      >
        {() =>
          gold ? (
            <Flow
              // Another table or model begins without the changes of the one before.
              key={`${gold.key}/${model?.key}`}
              project={project}
              tables={all}
              gold={gold}
              training={training}
              model={model}
              canEdit={canEdit}
              choosers={
                <>
                  {(models.data?.length ?? 0) > 1 && (
                    <SelectField
                      label="Model"
                      options={(models.data ?? []).map(({ key, name }) => ({
                        id: key,
                        label: name,
                      }))}
                      value={model?.key ?? null}
                      onChange={choose('model')}
                    />
                  )}
                  {golds.length > 1 && (
                    <SelectField
                      label="Table of features"
                      options={golds.map(({ key, name }) => ({ id: key, label: name }))}
                      value={gold.key}
                      onChange={choose('table')}
                    />
                  )}
                </>
              }
            />
          ) : (
            <>
              <PageHeader title="Data and features" />
              <EmptyState
                title={all.length ? 'No table of features yet' : 'No data yet'}
                action={
                  canEdit && all.length ? (
                    <Button onClick={() => setIsCreating(true)}>New gold table</Button>
                  ) : undefined
                }
              >
                {all.length
                  ? 'A table in gold joins the clean ones, and has the features that models learn from. '
                  : 'Everything begins with the files that people upload in the Data tab. '}
                {toData}
              </EmptyState>
            </>
          )
        }
      </Loaded>
      {isCreating && <NewGoldDialog project={project} onClose={() => setIsCreating(false)} />}
    </>
  );
}

type FlowProps = {
  project: string;
  tables: Table[];
  gold: Table;
  training: Table | undefined;
  model: Model | undefined;
  canEdit: boolean;
  choosers: React.ReactNode;
};

/** Asks for the rules of every table, which say what features there are. */
function Flow(props: FlowProps) {
  const { project, tables, gold, training } = props;
  const uploaded = tables.filter(({ kind }) => kind === 'table').map(({ key }) => key);
  const wanted = [...uploaded, gold.key, ...(training ? [training.key] : [])];
  const details = useTableDetails(project, wanted);
  useFreshDetails(project, tables);
  const isComplete = !details.isPending && !details.error;
  return (
    <Loaded
      query={{
        data: isComplete ? details.data : undefined,
        error: details.error,
        isPending: details.isPending && !details.error,
      }}
    >
      {(all) => {
        const find = (key: string | undefined) => all.find((one) => one.key === key);
        const whole = find(gold.key);
        if (!whole) return null;
        return (
          <Chosen
            {...props}
            uploaded={all.filter(({ kind }) => kind === 'table')}
            // The list is asked for while something moves, so its states are the newest ones.
            gold={{ ...whole, ...gold }}
            training={training && find(training.key) && { ...find(training.key)!, ...training }}
          />
        );
      }}
    </Loaded>
  );
}

/** When the list says that a table is different, what is known of it is asked for again. */
function useFreshDetails(project: string, tables: Table[]) {
  const client = useQueryClient();
  const now = tables
    .map(({ key, state, levels }) => [key, state, ...Object.values(levels).map((l) => l?.number)])
    .join('|');
  const seen = useRef(now);
  useEffect(() => {
    if (now === seen.current) return;
    seen.current = now;
    void client.invalidateQueries({ queryKey: ['data', project, 'table'] });
  }, [client, project, now]);
}

const ASK_MS = 2500;
const MOST_ASKS = 24;

/** Between the table of gold and the training set nothing moves for a moment: it keeps asking. */
function useAskAgain(project: string, isWaiting: boolean) {
  const client = useQueryClient();
  useEffect(() => {
    if (!isWaiting) return;
    let asks = 0;
    const turn = setInterval(() => {
      asks += 1;
      if (asks >= MOST_ASKS) clearInterval(turn);
      void client.invalidateQueries({ queryKey: ['data', project, 'tables'] });
    }, ASK_MS);
    return () => clearInterval(turn);
  }, [client, project, isWaiting]);
}

function Chosen(
  props: Omit<FlowProps, 'gold' | 'training'> & {
    uploaded: TableDetail[];
    gold: TableDetail;
    training: TableDetail | undefined;
  }
) {
  const { project, uploaded, gold, training, model, canEdit } = props;
  const navigate = useNavigate();
  const changeGold = useChangeGoldTable(project);
  const prepare = usePrepareTrainingSet(project);
  const [focus, setFocus] = useState('store');
  const [edited, setEdited] = useState<Choice | null>(null);
  // The features and the set of the last run: the page says "changed" only after another click.
  const [asked, setAsked] = useState<Choice | null>(null);

  const sources = uploaded.filter(({ outcome }) => !outcome);
  const outcomes = uploaded.filter(({ outcome }) => outcome);
  const before = goldSettings(gold);
  const settings = (training?.settings ?? {}) as Partial<TrainingSetIn>;
  // Its settings can be of another table of features, and then only the shares are the same.
  const isOfThisGold = settings.features === gold.key;
  const now = choiceOf(before, sources, settings, outcomes[0]?.key ?? null);
  const choice = edited ?? now;
  const differs = (other: Choice) => !sameFeatures(choice, other) || !sameSet(choice, other);
  const isChanged = differs(now) && !(asked && !differs(asked));
  const problem = problemOf(
    choice,
    sources.find(({ key }) => key === before.base)
  );
  const isMoving = [gold.state, training?.state].includes('moving');
  const running = [gold, training].find((table) => table?.state === 'moving')?.pipeline;
  const isSaving = changeGold.isPending || prepare.isPending;
  const isBuilt = Boolean(training?.levels.training) && isOfThisGold && !isChanged;
  const isOld = isBuilt && isBehind(training, gold) && !isMoving;
  const isStuck = [gold.state, training?.state].some((s) => s === 'stopped' || s === 'paused');
  const isLate = !training || isBehind(training, gold);
  useAskAgain(project, Boolean(asked && model && isLate) && !isMoving && !isStuck);
  const others = gold.used_by.filter(({ key }) => key !== training?.key);

  const run = () => {
    const set: TrainingSetIn | null =
      model && choice.outcomes
        ? {
            ...USUAL,
            ...pickShares(settings),
            model: model.key,
            features: gold.key,
            outcomes: choice.outcomes,
            validation_share: choice.validation,
          }
        : null;
    const onSuccess = () => setAsked(choice);
    if (!sameFeatures(choice, now) || !set) {
      const change = { ...settingsWith(before, sources, choice), then_prepare: set };
      changeGold.mutate({ table: gold.key, change }, { onSuccess });
    } else {
      prepare.mutate(set, { onSuccess });
    }
  };

  return (
    <>
      <PageHeader
        title="Data and features"
        lead={
          <>
            Choose what a model learns from. Files and rules are in the{' '}
            <TextLink to={dataPath(project)}>Data tab</TextLink>.
          </>
        }
        actions={
          <>
            {props.choosers}
            {problem && canEdit && (
              <span role="alert" style={{ color: '#A3003A', fontWeight: 600, maxWidth: 360 }}>
                {problem}
              </span>
            )}
            {!problem && canEdit && (isChanged || isOld) && (
              <span
                role="status"
                style={{
                  padding: '3px 11px',
                  borderRadius: 999,
                  backgroundColor: '#FFF1D6',
                  color: '#6B4300',
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                {isChanged ? 'Something changed. Run it' : 'There are newer features. Run it'}
              </span>
            )}
            {running && (
              <TextLink to={pipelinePath(project, running.key)}>See it run, step by step</TextLink>
            )}
            {canEdit && (
              <Button
                kind={isBuilt && !isOld ? 'secondary' : 'primary'}
                disabled={Boolean(problem) || isMoving}
                isLoading={isSaving}
                onClick={run}
              >
                {isMoving ? 'Running' : isBuilt ? 'Run again' : 'Run'}
              </Button>
            )}
            {model && isBuilt && training?.state === 'ready' && (
              <Button onClick={() => navigate(editorPath(project, model.key))}>
                Train a model
              </Button>
            )}
          </>
        }
      />
      {(changeGold.error ?? prepare.error) ? (
        <Problem error={changeGold.error ?? prepare.error} />
      ) : null}
      <div style={{ display: 'grid', gap: 4, paddingBottom: 12 }}>
        {[...uploaded, gold, training].map(
          (table) =>
            table &&
            ['paused', 'stopped'].includes(table.state) && (
              <Help key={table.key}>
                <TextLink to={tablePath(project, table.key)}>{table.name}</TextLink>:{' '}
                <TableProblem project={project} table={table} />
              </Help>
            )
        )}
        {!model && (
          <Help>
            There is no model yet, so only the features can be made.{' '}
            <TextLink to={`/p/${project}`}>Register a model</TextLink>
          </Help>
        )}
        {model && !outcomes.length && (
          <Help>
            No table says what happened later, so there is nothing to learn yet. Upload it in the{' '}
            <TextLink to={dataPath(project)}>Data tab</TextLink>.
          </Help>
        )}
        {isChanged && gold.in_production.length > 0 && (
          <Help>
            {gold.in_production
              .map((one) => `Version ${one.version} of ${one.model}`)
              .join(' and ')}{' '}
            is in production and reads {gold.name}. Adding features is safe. If you take one out, or
            change where it comes from, Nexus stops scoring with it until you put another version in
            production.
          </Help>
        )}
        {isChanged && others.length > 0 && (
          <Help>
            <Quiet>
              {others.map(({ name }) => name).join(' and ')} also uses {gold.name}. Next time it is
              prepared, it will have these features.
            </Quiet>
          </Help>
        )}
      </div>
      <Drawing
        project={project}
        model={model?.key}
        rows={[
          ...sources.map((table) => ({ table, features: featuresOf(table), isOutcome: false })),
          ...outcomes.map((table) => ({ table, features: [], isOutcome: true })),
        ]}
        gold={gold}
        training={isOfThisGold ? training : undefined}
        choice={choice}
        isChanged={isChanged && !sameFeatures(choice, now)}
        canEdit={canEdit && !isMoving && !isSaving}
        focus={focus}
        onFocus={setFocus}
        onChange={setEdited}
      />
      <Details project={project} about={aboutFocus(focus, uploaded, gold, training)} />
    </>
  );
}

function pickShares({ test_share, test_customers, most_without }: Partial<TrainingSetIn>) {
  const known = { test_share, test_customers, most_without };
  return Object.fromEntries(Object.entries(known).filter(([, value]) => value !== undefined));
}

function aboutFocus(
  focus: string,
  uploaded: TableDetail[],
  gold: TableDetail,
  training: TableDetail | undefined
) {
  const [kind, rest = ''] = focus.split(/:(.*)/s);
  const [key, name] = rest.split(/\/(.*)/s);
  const table = uploaded.find((one) => one.key === key);
  if (table && kind === 'source') return aboutSource(table);
  if (table && kind === 'feature') return aboutFeature(table, name, gold);
  if (table && kind === 'outcome') return aboutOutcome(table);
  if (['train', 'validation', 'test'].includes(kind)) return aboutSplit(kind as Split, training);
  return aboutStore(gold);
}

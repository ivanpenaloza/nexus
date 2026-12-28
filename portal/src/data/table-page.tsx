import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { useParams } from 'react-router-dom';

import { useProject } from '../api/hooks';
import { EmptyState, Loaded, PageHeader, Panel, Section } from '../components/layout';
import { TextLink } from '../components/text-link';
import { useProjectKey } from '../pages/use-project-key';
import { StatePill } from '../pipelines/marks';
import { INK } from '../pipelines/parts';
import { pipelinePath } from '../pipelines/paths';
import { Trail } from '../shell/trail';
import { SERIES } from '../theme/chart-colors';
import { Bars } from './bits';
import { Flow } from './flow';
import { ColumnsTable } from './columns';
import { useTable } from './hooks';
import { dataPath, tablePath } from './paths';
import { QuarantineSection } from './quarantine';
import { RulesSection } from './rules-section';
import { TrainingDialog } from './training-dialog';
import { TrainingParts } from './training-parts';
import { UploadDialog } from './upload-dialog';
import { shareWords, stateOf } from './words';
import { Versions, versionsWords } from './versions';

import type { SharedTableIn, TableDetail, TableVersion } from './types';

/** One table of the project: where it is now, all its versions, and the rules of its files. */
export function TablePage() {
  const projectKey = useProjectKey();
  const { table: key = '' } = useParams();
  const project = useProject(projectKey);
  const table = useTable(projectKey, key);
  const canEdit = Boolean(project.data && project.data.role !== 'viewer');
  return (
    <>
      <Trail
        steps={[
          { label: 'Projects', to: '/' },
          { label: project.data?.name ?? projectKey, to: `/p/${projectKey}` },
          { label: 'Data', to: dataPath(projectKey) },
          { label: table.data?.name ?? key },
        ]}
      />
      <Loaded query={table}>
        {(loaded) => <Content project={projectKey} table={loaded} canEdit={canEdit} />}
      </Loaded>
    </>
  );
}

const ABOUT: Record<TableDetail['kind'], string> = {
  table: 'People upload its files to bronze, and Nexus leaves them clean in silver.',
  shared: 'Nexus joins it from clean tables, and makes it again each time that one changes.',
  training: 'What a model learns from. It is made from gold and silver.',
};

function Content(props: { project: string; table: TableDetail; canEdit: boolean }) {
  const { project, table, canEdit } = props;
  const [doing, setDoing] = useState<'upload' | 'again'>();
  const { word, mark } = stateOf(table);
  const newest = newestOf(table);
  const action = canEdit && (
    <>
      {table.kind === 'table' && <Button onClick={() => setDoing('upload')}>Upload a file</Button>}
      {table.kind === 'training' && (
        <Button kind="secondary" onClick={() => setDoing('again')}>
          Prepare it again
        </Button>
      )}
    </>
  );
  return (
    <>
      <PageHeader
        title={table.name}
        lead={table.description || ABOUT[table.kind]}
        actions={
          <>
            <StatePill name={mark} word={word} />
            {action}
          </>
        }
      />
      <WhatToKnow project={project} table={table} />
      <Flow project={project} table={table} />
      {newest?.detail.parts && <TrainingParts table={table} version={newest} />}
      <QuarantineSection project={project} table={table} canEdit={canEdit} />
      <Section title="Versions" lead={table.versions.length ? versionsWords(table) : undefined}>
        {table.versions.length ? (
          <Versions project={project} table={table} canEdit={canEdit} />
        ) : (
          <EmptyState title="No versions yet">
            {table.kind === 'table'
              ? 'Each file that someone uploads is a version, first in bronze and then in silver.'
              : 'Nexus makes the first one as soon as the tables that it needs are ready.'}
          </EmptyState>
        )}
      </Section>
      <HowItIsMade project={project} table={table} version={newest} />
      {newest && (
        <Section
          title="Columns"
          lead={
            newest.layer === 'bronze'
              ? `As they are in version ${newest.number}, in bronze.`
              : `Of version ${newest.number}, in use.`
          }
        >
          <ColumnsTable table={table} version={newest} />
        </Section>
      )}
      {table.rules && (
        <RulesSection
          project={project}
          table={{ ...table, rules: table.rules }}
          canEdit={canEdit}
        />
      )}
      {doing === 'upload' && (
        <UploadDialog project={project} table={table} onClose={() => setDoing(undefined)} />
      )}
      {doing === 'again' && (
        <TrainingDialog project={project} again={table} onClose={() => setDoing(undefined)} />
      )}
    </>
  );
}

/** The version that others use now; a file that never became clean when there is no other. */
function newestOf({ versions }: TableDetail): TableVersion | undefined {
  const inUse = versions.filter((version) => version.is_current);
  return inUse.find((version) => version.layer !== 'bronze') ?? inUse[0];
}

/** What stops the table, or what it waits for. Nothing while all goes well. */
function WhatToKnow({ project, table }: { project: string; table: TableDetail }) {
  const [css] = useStyletron();
  const { state, problem, pipeline, kind } = table;
  const isGood = state === 'ready' || state === 'empty';
  if (isGood) return null;
  const link = pipeline && (
    <TextLink to={pipelinePath(project, pipeline.key)}>{pipeline.name}</TextLink>
  );
  const last =
    kind === 'table' ? table.levels.silver : (table.levels.gold ?? table.levels.training);
  const isBad = state === 'stopped';
  return (
    <div
      role="status"
      className={css({
        marginBottom: '20px',
        padding: '12px 16px',
        borderRadius: '14px',
        fontSize: '15px',
        lineHeight: '22px',
        backgroundColor: isBad ? '#FCE8EE' : state === 'paused' ? '#FDF3DC' : '#E6F0FA',
        color: isBad ? '#8A0031' : state === 'paused' ? '#6B4700' : INK.strong,
      })}
    >
      {state === 'moving' && (
        <>
          {kind === 'table'
            ? 'Nexus is cleaning the newest file. '
            : 'Nexus is making a new version. '}
          You can follow it in {link ?? 'its pipeline'}.
        </>
      )}
      {state === 'paused' && <>It waits because its pipeline is paused. Turn on {link}.</>}
      {isBad && (
        <>
          {problem ?? 'The run did not finish.'}{' '}
          {last
            ? `Version ${last.number} is still the one in use.`
            : 'There is no good version yet.'}
        </>
      )}
    </div>
  );
}

/** From which columns a table of gold is made, and how much was found in each table. */
function HowItIsMade(props: {
  project: string;
  table: TableDetail;
  version: TableVersion | undefined;
}) {
  const [css] = useStyletron();
  const { project, table, version } = props;
  if (table.kind !== 'shared' || !table.settings) return null;
  // The API gives back what was asked for when it was created.
  const { base, columns, tables, least_found } = table.settings as unknown as SharedTableIn;
  const nameOf = (key: string) => table.sources.find((one) => one.key === key)?.name ?? key;
  const found = version?.detail.found ?? [];
  const only = (chosen: string[]) => (chosen.length ? chosen.join(', ') : 'all its columns');
  return (
    <Section
      title="How it is made"
      lead="For each customer and day, it takes the newest row that was already known on that day."
    >
      <Panel>
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '24px 40px',
            fontSize: '14px',
            lineHeight: '21px',
          })}
        >
          <ul className={css({ margin: 0, paddingLeft: '18px' })}>
            <li>
              Begins with <TextLink to={tablePath(project, base)}>{nameOf(base)}</TextLink>:{' '}
              {only(columns)}
            </li>
            {tables.map((one) => (
              <li key={one.table}>
                Adds <TextLink to={tablePath(project, one.table)}>{nameOf(one.table)}</TextLink>:{' '}
                {only(one.columns)}
                {one.within !== null && `, at most ${one.within} days old`}
              </li>
            ))}
          </ul>
          {found.length > 0 && (
            <div>
              <h3 className={css({ margin: '0 0 10px', fontSize: '14px', lineHeight: '20px' })}>
                Rows with something known in each table
              </h3>
              <Bars
                label="Rows with something known in each table"
                color={SERIES[0]}
                bars={found.map((one) => ({
                  name: nameOf(one.table),
                  share: one.share,
                  value: shareWords(one.share),
                }))}
              />
              <p className={css({ margin: '10px 0 0', fontSize: '13px', color: INK.soft })}>
                With less than {least_found}%, it stops.
              </p>
            </div>
          )}
        </div>
      </Panel>
    </Section>
  );
}

import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { DataTable } from '../components/data-table';
import { EmptyState, Loaded, Section } from '../components/layout';
import { TextLink } from '../components/text-link';
import { INK } from '../pipelines/parts';
import { StateMark } from './bits';
import { Board, Problem } from './board';
import { useTables } from './hooks';
import { NewGoldDialog } from './new-gold-dialog';
import { NewTableDialog } from './new-table-dialog';
import { tablePath } from './paths';
import { TrainingDialog } from './training-dialog';
import { daysWords, namesWords } from './words';

import type { Project } from '../api/types';
import type { Table } from './types';

type Making = 'table' | 'gold' | 'training';

/** The data of a project: the medallion, and the training sets that are made from it. */
export function DataTab({ project }: { project: Project }) {
  const tables = useTables(project.key);
  const [making, setMaking] = useState<Making>();
  const canEdit = project.role !== 'viewer';
  const close = () => setMaking(undefined);
  return (
    <>
      <Loaded query={tables}>
        {({ buckets, tables: all }) =>
          all.length ? (
            <Levels
              project={project.key}
              buckets={buckets}
              tables={all}
              onMake={canEdit ? setMaking : undefined}
            />
          ) : (
            <EmptyState
              title="No data yet"
              action={canEdit && <Button onClick={() => setMaking('table')}>New table</Button>}
            >
              Nexus keeps the data in three levels. Bronze is each file as it arrived, silver is the
              same data clean, and gold is ready for the models. Upload a file, and Nexus takes it
              from one level to the next.
            </EmptyState>
          )
        }
      </Loaded>
      {making === 'table' && <NewTableDialog project={project.key} onClose={close} />}
      {making === 'gold' && <NewGoldDialog project={project.key} onClose={close} />}
      {making === 'training' && <TrainingDialog project={project.key} onClose={close} />}
    </>
  );
}

function Levels(props: {
  project: string;
  buckets: Parameters<typeof Board>[0]['buckets'];
  tables: Table[];
  onMake?: (what: Making) => void;
}) {
  const [css] = useStyletron();
  const { project, buckets, tables, onMake } = props;
  const uploaded = tables.filter((table) => table.kind === 'table');
  const gold = tables.filter((table) => table.kind === 'shared');
  const training = tables.filter((table) => table.kind === 'training');
  // What says what happened later is never joined: a model would see the future.
  const canJoin = onMake && uploaded.some((table) => !table.outcome);
  const canPrepare = onMake && gold.length > 0 && uploaded.some((table) => table.outcome);
  const makeGold = canJoin && (
    <Button kind="secondary" onClick={() => onMake('gold')}>
      New gold table
    </Button>
  );
  return (
    <>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '20px',
        })}
      >
        <p
          className={css({
            flexGrow: 1,
            flexBasis: '320px',
            margin: 0,
            fontSize: '15px',
            lineHeight: '22px',
            color: INK.soft,
          })}
        >
          Each file that arrives goes from bronze to silver, and from there to gold, by itself.
          Every version is kept and never changes.
        </p>
        {gold.length > 0 && makeGold}
        {onMake && <Button onClick={() => onMake('table')}>New table</Button>}
      </div>
      <Board
        project={project}
        buckets={buckets}
        uploaded={uploaded}
        gold={gold}
        noGold={<NoGold action={makeGold} />}
      />
      <Section
        title="Training sets"
        lead="What each model learns from, in three parts: training, validation and test. They are made from gold and silver, and are not a level of the medallion."
        action={
          canPrepare && training.length > 0 ? (
            <Button kind="secondary" onClick={() => onMake('training')}>
              Prepare a training set
            </Button>
          ) : undefined
        }
      >
        {training.length ? (
          <DataTable
            caption="Training sets"
            rows={training}
            rowKey={(table) => table.key}
            columns={[
              {
                header: 'Training set',
                cell: (table) => (
                  <TextLink to={tablePath(project, table.key)}>{table.name}</TextLink>
                ),
              },
              { header: 'Made from', cell: (table) => namesWords(table.sources) },
              {
                header: 'State',
                cell: (table) => (
                  <>
                    <StateMark table={table} />
                    <div>
                      <Problem project={project} table={table} />
                    </div>
                  </>
                ),
              },
              {
                header: 'Version',
                align: 'right',
                narrow: true,
                cell: (table) => table.levels.training?.number ?? '',
              },
              {
                header: 'Rows',
                align: 'right',
                narrow: true,
                cell: (table) => table.rows?.toLocaleString('en-US') ?? '',
              },
              { header: 'Days', narrow: true, cell: (table) => daysWords(table.days) },
            ]}
          />
        ) : (
          <EmptyState
            title="No training sets yet"
            action={
              canPrepare && (
                <Button onClick={() => onMake('training')}>Prepare a training set</Button>
              )
            }
          >
            It joins a table of gold with one that says what happened later, such as a missed
            payment.
          </EmptyState>
        )}
      </Section>
    </>
  );
}

function NoGold({ action }: { action: React.ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: '10px',
        flexGrow: 1,
        boxSizing: 'border-box',
        padding: '14px 18px',
        border: '1px dashed #A9C6CE',
        borderRadius: '14px',
        fontSize: '14px',
        lineHeight: '20px',
        color: INK.soft,
      })}
    >
      Nothing in gold yet. A table of gold joins clean tables, with only what was known on each day.
      {action}
    </div>
  );
}

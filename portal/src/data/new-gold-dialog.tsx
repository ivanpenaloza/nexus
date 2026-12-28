import { useState } from 'react';
import { useStyletron } from 'baseui';
import { useNavigate } from 'react-router-dom';

import { FormDialog } from '../components/form-dialog';
import { toKey } from '../components/format';
import { Loaded } from '../components/layout';
import { CHECK } from '../pipelines/control/ui';
import { INK, LINE } from '../pipelines/parts';
import { Checks, FieldRow, Fields, Help, NumberField, SelectField, TextField } from './fields';
import { useCreateGoldTable, useTableDetails, useTables } from './hooks';
import { tablePath } from './paths';
import { customerOf } from './rules';

import type { SharedTableIn, TableDetail } from './types';

type Added = SharedTableIn['tables'][number];

/** Columns to choose from; the customer and the day always go, and personal ones never do. */
const columnsOf = ({ rules }: TableDetail) =>
  (rules?.columns ?? [])
    .filter(({ name, kind }) => !['id', 'personal'].includes(kind) && name !== rules?.day)
    .map(({ name }) => ({ id: name, label: name }));

/** A table of gold, which joins clean ones and is made again each time that one changes. */
export function NewGoldDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const tables = useTables(project);
  const names = (tables.data?.tables ?? [])
    .filter((table) => table.kind === 'table' && !table.outcome)
    .map((table) => table.key);
  const details = useTableDetails(project, names);
  const navigate = useNavigate();
  const create = useCreateGoldTable(project);
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [added, setAdded] = useState<Added[]>([]);
  const [least, setLeast] = useState(50);

  const canJoin = details.data.filter(({ rules }) => rules && customerOf(rules) && rules.day);
  const cannot = details.data.filter((table) => !canJoin.includes(table));
  const base = canJoin.find((table) => table.key === chosen) ?? canJoin[0];
  const others = canJoin.filter((table) => table !== base);
  // In the order of the screen, whatever the order of the clicks.
  const toAdd = others.flatMap((table) => added.find((one) => one.table === table.key) ?? []);

  const handleSubmit = () =>
    create.mutate(
      {
        name: name.trim(),
        description: '',
        base: base.key,
        columns,
        tables: toAdd,
        least_found: least,
      },
      { onSuccess: (table) => navigate(tablePath(project, table.key)) }
    );

  return (
    <FormDialog
      title="New gold table"
      submitLabel="Create table"
      isWide
      isSaving={create.isPending}
      error={create.error}
      canSubmit={Boolean(toKey(name) && base)}
      onSubmit={handleSubmit}
      onClose={onClose}
    >
      <Loaded
        query={{
          data: tables.data && !details.isPending && !details.error ? canJoin : undefined,
          error: tables.error ?? details.error,
          isPending: tables.isPending || (details.isPending && !details.error),
        }}
      >
        {() => (
          <Fields>
            <TextField
              label="Name of the table"
              placeholder="e.g. Card features"
              value={name}
              onChange={setName}
            />
            {base ? (
              <>
                <FieldRow>
                  <SelectField
                    label="Table to begin with"
                    help="Gold has one row for each of its rows: a customer on a day."
                    options={canJoin.map((table) => ({ id: table.key, label: table.name }))}
                    value={base.key}
                    onChange={(key) => {
                      setChosen(key);
                      setColumns([]);
                    }}
                  />
                  <Checks
                    label={`Columns of ${base.name}`}
                    help="Without a choice, all of them."
                    options={columnsOf(base)}
                    value={columns}
                    onChange={setColumns}
                  />
                </FieldRow>
                <div>
                  <h3 style={{ margin: '0 0 8px', fontSize: 14, lineHeight: '20px' }}>
                    Tables to add
                  </h3>
                  {others.map((table) => (
                    <ToAdd
                      key={table.key}
                      table={table}
                      added={toAdd.find((one) => one.table === table.key)}
                      onChange={(next) =>
                        setAdded([
                          ...added.filter((one) => one.table !== table.key),
                          ...(next ? [next] : []),
                        ])
                      }
                    />
                  ))}
                  {!others.length && <Help>There is no other table to add.</Help>}
                  <Help>
                    For each customer and day, Nexus takes the newest row that was already known on
                    that day, and never one from later.
                  </Help>
                </div>
                {toAdd.length > 0 && (
                  <NumberField
                    label="Rows with something known in each table, at least"
                    unit="%"
                    min={0}
                    max={100}
                    help="With fewer, nothing is written in gold and the last good version stays."
                    value={least}
                    onChange={(share) => setLeast(share ?? 0)}
                  />
                )}
              </>
            ) : (
              <Help>
                No table can be joined yet. Its rules must say who the customer is and the day of
                each row.
              </Help>
            )}
            {base && cannot.length > 0 && (
              <Help>
                Without a customer or a day, so they cannot be joined:{' '}
                {cannot.map((table) => table.name).join(', ')}.
              </Help>
            )}
          </Fields>
        )}
      </Loaded>
    </FormDialog>
  );
}

function ToAdd(props: {
  table: TableDetail;
  added: Added | undefined;
  onChange: (added: Added | undefined) => void;
}) {
  const [css] = useStyletron();
  const { table, added, onChange } = props;
  return (
    <div
      className={css({
        marginBottom: '10px',
        padding: '12px 16px',
        border: `1px solid ${LINE}`,
        borderRadius: '14px',
        backgroundColor: added ? '#FFFFFF' : '#FAFCFD',
      })}
    >
      <label
        className={css({ display: 'flex', gap: '10px', fontSize: '15px', lineHeight: '21px' })}
      >
        <input
          type="checkbox"
          checked={Boolean(added)}
          style={CHECK}
          onChange={(event) =>
            onChange(
              event.target.checked ? { table: table.key, columns: [], within: null } : undefined
            )
          }
        />
        <span>
          <strong>{table.name}</strong>
          {table.description && (
            <span className={css({ display: 'block', color: INK.soft })}>{table.description}</span>
          )}
        </span>
      </label>
      {added && (
        <div className={css({ paddingTop: '14px' })}>
          <FieldRow>
            <Checks
              label={`Columns of ${table.name}`}
              help="Without a choice, all of them."
              options={columnsOf(table)}
              value={added.columns}
              onChange={(columns) => onChange({ ...added, columns })}
            />
            <NumberField
              label={`${table.name}, at most this old`}
              unit="days"
              min={0}
              max={3650}
              placeholder="Any"
              help="What is older counts as missing."
              value={added.within}
              onChange={(within) => onChange({ ...added, within })}
            />
          </FieldRow>
        </div>
      )}
    </div>
  );
}

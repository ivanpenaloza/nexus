import { useStyletron } from 'baseui';

import { CHECK, INPUT } from '../pipelines/control/ui';
import { INK, LINE } from '../pipelines/parts';
import { Checks, FieldRow, Fields, Help, NumberField, SelectField, Ways } from './fields';
import {
  canBeOutcome,
  customerOf,
  isNeeded,
  isNumber,
  withCustomer,
  withDay,
  withKind,
} from './rules';
import { KINDS } from './words';

import type { ReactNode } from 'react';
import type { ColumnKind, ColumnRule, Rules } from './types';

type Props = { rules: Rules; onChange: (rules: Rules) => void };

const optionsOf = (columns: ColumnRule[]) => columns.map(({ name }) => ({ id: name, label: name }));

/** What each column means: who the customer is, the day, and what each value must look like. */
export function ColumnsForm({ rules, onChange }: Props) {
  const { columns, day, outcome } = rules;
  const customer = customerOf(rules);
  return (
    <Fields>
      <FieldRow>
        <SelectField
          label="Who the customer is"
          help="In silver it becomes a code, so nobody sees the real number."
          none="No column says it"
          options={optionsOf(columns.filter((c) => c.kind !== 'personal'))}
          value={customer}
          onChange={(name) => onChange(withCustomer(rules, name))}
        />
        <SelectField
          label="The day of each row"
          help="Gold uses it to join only what was known on that day."
          none="No column says it"
          options={optionsOf(columns.filter((c) => c.kind === 'day'))}
          value={day}
          onChange={(name) => onChange(withDay(rules, name))}
        />
        <SelectField
          label="What happened later"
          help="Such as a missed payment. A model learns to say it. It needs a customer and a day."
          none="This table does not say it"
          options={
            customer && day
              ? optionsOf(
                  columns.filter((c) => canBeOutcome(c.kind) && !rules.key.includes(c.name))
                )
              : []
          }
          value={outcome}
          onChange={(name) => onChange({ ...rules, outcome: name })}
        />
      </FieldRow>
      <div>
        <ColumnsTable rules={rules} onChange={onChange} />
        <Help>
          Personal columns, such as a name, a phone or an address, stay in bronze. They never go to
          silver or gold.
        </Help>
      </div>
    </Fields>
  );
}

function ColumnsTable({ rules, onChange }: Props) {
  const [css] = useStyletron();
  const change = (name: string, part: Partial<ColumnRule>) =>
    onChange({
      ...rules,
      columns: rules.columns.map((one) => (one.name === name ? { ...one, ...part } : one)),
    });
  const small = css({ ...INPUT, minHeight: '36px', padding: '0 10px', width: '100%' });
  const limit = (column: ColumnRule, side: 'least' | 'most', word: string) => (
    <input
      type="number"
      step="any"
      aria-label={`${word} value of ${column.name}`}
      placeholder="Any"
      value={column[side] ?? ''}
      onChange={(event) =>
        change(column.name, {
          [side]: event.target.value === '' ? null : Number(event.target.value),
        })
      }
      className={small}
    />
  );
  return (
    <div
      className={css({
        maxHeight: '340px',
        overflow: 'auto',
        border: `1px solid ${LINE}`,
        borderRadius: '14px',
      })}
    >
      <table
        className={css({
          width: '100%',
          minWidth: '640px',
          borderCollapse: 'collapse',
          fontSize: '14px',
          lineHeight: '20px',
        })}
      >
        <caption className={css({ position: 'absolute', left: '-10000px' })}>
          What each column is
        </caption>
        <thead>
          <tr>
            <Head>Column</Head>
            <Head width="22%">What it is</Head>
            <Head width="16%">Never empty</Head>
            <Head width="17%">Smallest</Head>
            <Head width="17%">Largest</Head>
          </tr>
        </thead>
        <tbody>
          {rules.columns.map((column) => {
            const { name, kind } = column;
            const needed = isNeeded(rules, column);
            return (
              <tr key={name} style={{ borderTop: `1px solid ${LINE}` }}>
                <th
                  scope="row"
                  className={css({
                    padding: '8px 14px',
                    textAlign: 'left',
                    fontWeight: 600,
                    overflowWrap: 'anywhere',
                  })}
                >
                  {name}
                </th>
                <Value>
                  <select
                    aria-label={`What ${name} is`}
                    value={kind}
                    onChange={(event) =>
                      onChange(withKind(rules, name, event.target.value as ColumnKind))
                    }
                    className={small}
                  >
                    {Object.entries(KINDS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Value>
                <Value>
                  {kind !== 'personal' && (
                    <input
                      type="checkbox"
                      aria-label={`${name} is never empty`}
                      checked={needed || column.required}
                      disabled={needed}
                      style={CHECK}
                      onChange={(event) => change(name, { required: event.target.checked })}
                    />
                  )}
                </Value>
                {isNumber(kind) && <Value>{limit(column, 'least', 'Smallest')}</Value>}
                {isNumber(kind) && <Value>{limit(column, 'most', 'Largest')}</Value>}
                {!isNumber(kind) && (
                  <Value span={2}>
                    {kind === 'day' ? (
                      <select
                        aria-label={`How ${name} is written`}
                        value={column.day_first ? 'day' : 'year'}
                        onChange={(event) =>
                          change(name, { day_first: event.target.value === 'day' })
                        }
                        className={small}
                      >
                        <option value="year">Written as 2026-12-31</option>
                        <option value="day">Written as 31/12/2026</option>
                      </select>
                    ) : (
                      <span style={{ color: INK.soft }}>
                        {kind === 'personal' ? 'Stays in bronze' : ''}
                      </span>
                    )}
                  </Value>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Head({ children, width }: { children: ReactNode; width?: string }) {
  const [css] = useStyletron();
  return (
    <th
      scope="col"
      style={{ width }}
      className={css({
        position: 'sticky',
        top: 0,
        zIndex: 1,
        padding: '10px 14px',
        textAlign: 'left',
        fontWeight: 600,
        color: INK.soft,
        backgroundColor: '#EDF6F7',
      })}
    >
      {children}
    </th>
  );
}

function Value({ children, span }: { children: ReactNode; span?: number }) {
  return (
    <td colSpan={span} style={{ padding: '6px 14px' }}>
      {children}
    </td>
  );
}

/** How files arrive: what each one brings, which row is which, and how much can be wrong. */
export function ArrivalForm({ rules, onChange }: Props) {
  return (
    <Fields>
      <Ways
        label="What each file brings"
        options={[
          {
            id: 'everything',
            label: 'Everything',
            help: 'The newest file takes the place of the ones before it.',
          },
          {
            id: 'new',
            label: 'Only what is new',
            help: 'All the files count together. If a row comes twice, the newest file is right.',
          },
        ]}
        value={rules.adds ? 'new' : 'everything'}
        onChange={(way) => onChange({ ...rules, adds: way === 'new' })}
      />
      <Checks
        label="Columns that say which row it is"
        help="There is only one good row for each. Usually, the customer and the day."
        options={optionsOf(rules.columns.filter((c) => c.kind !== 'personal'))}
        value={rules.key}
        onChange={(key) =>
          onChange({
            ...rules,
            key,
            outcome: rules.outcome && key.includes(rules.outcome) ? null : rules.outcome,
          })
        }
      />
      <FieldRow>
        <NumberField
          label="Known after"
          unit="days"
          min={0}
          max={3650}
          help={
            rules.outcome
              ? 'Days until the bank knows what happened. The test of a model starts that much later.'
              : 'Days from the day of a row until the bank really has it.'
          }
          value={rules.known_after}
          onChange={(days) => onChange({ ...rules, known_after: days ?? 0 })}
        />
        <NumberField
          label="Bad rows, at most"
          unit="%"
          min={0}
          max={100}
          help="Bad rows go to quarantine, with the reason. With more than this, nothing goes to silver and the last good version stays."
          value={rules.most_bad}
          onChange={(share) => onChange({ ...rules, most_bad: share ?? 0 })}
        />
      </FieldRow>
    </Fields>
  );
}

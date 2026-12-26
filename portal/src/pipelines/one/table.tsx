import { useStyletron } from 'baseui';

import { INK, LINE } from '../parts';
import { PADDING } from './ui';

import type { ReactNode } from 'react';

export type PanelColumn<T> = {
  label: string;
  /** In percent. */
  width?: number;
  cell: (row: T) => ReactNode;
};

/** A table without a frame, for the panel. The first column names the row. */
export function PanelTable<T>(props: {
  caption: string;
  columns: PanelColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  /** For lists of a name and a value, where titles would say nothing. */
  hidesTitles?: boolean;
}) {
  const [css] = useStyletron();
  const hidden = {
    position: 'absolute',
    width: '1px',
    height: '1px',
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
  } as const;
  const cell = {
    padding: '9px 8px',
    textAlign: 'left',
    verticalAlign: 'top',
    lineHeight: '20px',
    overflowWrap: 'break-word',
    ':first-child': { paddingLeft: `${PADDING}px` },
    ':last-child': { paddingRight: `${PADDING}px` },
  } as const;
  return (
    <div className={css({ overflowX: 'auto' })}>
      <table
        className={css({
          width: '100%',
          // Many columns scroll on a phone instead of breaking every word.
          minWidth: props.columns.length > 4 ? '460px' : undefined,
          borderCollapse: 'collapse',
          fontSize: '14px',
          color: INK.strong,
          fontVariantNumeric: 'tabular-nums',
        })}
      >
        <caption className={css(hidden)}>{props.caption}</caption>
        <colgroup>
          {props.columns.map((column) => (
            <col key={column.label} style={{ width: column.width && `${column.width}%` }} />
          ))}
        </colgroup>
        <thead className={props.hidesTitles ? css(hidden) : undefined}>
          <tr>
            {props.columns.map((column) => (
              <th
                key={column.label}
                scope="col"
                className={css({
                  ...cell,
                  fontSize: '13px',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  color: INK.soft,
                })}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => (
            <tr key={props.rowKey(row)} className={css({ borderTop: `1px solid ${LINE}` })}>
              {props.columns.map((column, index) =>
                index === 0 ? (
                  <th key={column.label} scope="row" className={css({ ...cell, fontWeight: 600 })}>
                    {column.cell(row)}
                  </th>
                ) : (
                  <td key={column.label} className={css(cell)}>
                    {column.cell(row)}
                  </td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Long names may break anywhere, so that they never widen their table. */
const Long = ({ children }: { children: ReactNode }) => (
  <span style={{ overflowWrap: 'anywhere' }}>{children}</span>
);

export type Fact = { name: string; value: ReactNode; airflow?: string };

/** Names and values; with the name Airflow gives each one, when some have it. */
export function Facts(props: { caption: string; facts: Fact[]; hasAirflow?: boolean }) {
  const [css] = useStyletron();
  const columns: PanelColumn<Fact>[] = [
    { label: 'What', width: 32, cell: (fact) => fact.name },
    {
      label: 'Value',
      width: props.hasAirflow ? 42 : 68,
      cell: (fact) => <Long>{fact.value}</Long>,
    },
  ];
  if (props.hasAirflow) {
    columns.push({
      label: 'In Airflow',
      width: 26,
      cell: (fact) => (
        <span className={css({ fontSize: '13px', color: INK.soft })}>
          <Long>{fact.airflow ? <code>{fact.airflow}</code> : 'Only in Nexus'}</Long>
        </span>
      ),
    });
  }
  return (
    <PanelTable
      caption={props.caption}
      columns={columns}
      rows={props.facts}
      rowKey={(fact) => fact.name}
      hidesTitles={!props.hasAirflow}
    />
  );
}

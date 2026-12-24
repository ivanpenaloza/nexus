import { useStyletron } from 'baseui';

import type { ReactNode } from 'react';

export type Column<T> = {
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  /** Narrow columns keep to their content; the rest share the remaining width. */
  narrow?: boolean;
};

/** A plain table: header row, one row per record, numbers aligned right. */
export function DataTable<T>(props: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
}) {
  const [css, theme] = useStyletron();
  const cell = {
    padding: `${theme.sizing.scale500} ${theme.sizing.scale600}`,
    borderBottom: `1px solid ${theme.colors.borderOpaque}`,
    verticalAlign: 'middle',
  };
  return (
    <div
      className={css({
        overflowX: 'auto',
        border: `1px solid ${theme.colors.borderOpaque}`,
        borderRadius: theme.borders.radius400,
        backgroundColor: theme.colors.backgroundPrimary,
      })}
    >
      <table
        className={css({
          width: '100%',
          borderCollapse: 'collapse',
          ...theme.typography.ParagraphSmall,
          color: theme.colors.contentPrimary,
        })}
      >
        <caption className={css({ position: 'absolute', left: '-10000px' })}>
          {props.caption}
        </caption>
        <thead>
          <tr>
            {props.columns.map((column) => (
              <th
                key={column.header}
                scope="col"
                className={css({
                  ...cell,
                  ...theme.typography.LabelSmall,
                  textAlign: column.align ?? 'left',
                  backgroundColor: theme.colors.backgroundSecondary,
                  color: theme.colors.contentSecondary,
                  whiteSpace: 'nowrap',
                  width: column.narrow ? '1%' : undefined,
                })}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => (
            <tr key={props.rowKey(row)}>
              {props.columns.map((column) => (
                <td
                  key={column.header}
                  className={css({
                    ...cell,
                    textAlign: column.align ?? 'left',
                    fontVariantNumeric: 'tabular-nums',
                    whiteSpace: column.narrow ? 'nowrap' : undefined,
                  })}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

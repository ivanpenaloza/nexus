import { useStyletron } from 'baseui';

import type { ReactNode } from 'react';

export type Column<T> = {
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  /** Narrow columns keep to their content; the rest share the remaining width. */
  narrow?: boolean;
  /** A column of things to press, left out on paper. */
  screenOnly?: boolean;
};

/** A plain table: header row, one row per record, numbers aligned right. */
export function DataTable<T>(props: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  /** The row under the pointer, to point at the same thing elsewhere. */
  onPoint?: (row: T | undefined) => void;
  /** Past this height the rows scroll, under a header that stays in view. */
  maxHeight?: string;
}) {
  const [css, theme] = useStyletron();
  const cell = {
    padding: `${theme.sizing.scale500} ${theme.sizing.scale600}`,
    borderBottom: `1px solid ${theme.colors.borderOpaque}`,
    verticalAlign: 'middle',
  };
  return (
    <div
      data-table // on paper it shows every row, with smaller text
      className={css({
        // The header stays in view over the rows, and never over a window of the page.
        isolation: 'isolate',
        overflowX: 'auto',
        overflowY: props.maxHeight ? 'auto' : undefined,
        maxHeight: props.maxHeight,
        // Moving with the keyboard never leaves a row behind the header.
        scrollPaddingTop: props.maxHeight && '48px',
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
                data-no-print={column.screenOnly}
                className={css({
                  ...cell,
                  ...theme.typography.LabelSmall,
                  textAlign: column.align ?? 'left',
                  backgroundColor: theme.colors.backgroundSecondary,
                  color: theme.colors.contentSecondary,
                  whiteSpace: 'nowrap',
                  width: column.narrow ? '1%' : undefined,
                  ...(props.maxHeight && {
                    position: 'sticky',
                    top: 0,
                    zIndex: 1,
                    // The border of a collapsed table does not move with its cell.
                    boxShadow: `inset 0 -1px 0 ${theme.colors.borderOpaque}`,
                  }),
                })}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => (
            <tr
              key={props.rowKey(row)}
              onPointerEnter={() => props.onPoint?.(row)}
              onPointerLeave={() => props.onPoint?.(undefined)}
              className={
                props.onPoint &&
                css({ ':hover': { backgroundColor: theme.colors.backgroundSecondary } })
              }
            >
              {props.columns.map((column) => (
                <td
                  key={column.header}
                  data-no-print={column.screenOnly}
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

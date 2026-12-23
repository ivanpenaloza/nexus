import { styled } from 'baseui/styles';
import {
  StyledTable,
  StyledTableBodyCell,
  StyledTableBodyRow,
  StyledTableHeadCell,
  StyledTableHeadRow,
} from 'baseui/table-semantic';

import { formatCell, formatColumnName, isTextCell } from './utils/report-chart-utils';

import type { ReportChartProps } from './types';

/** A report table, such as the KPIs of each segment. Numbers are right-aligned. */
export function ReportTableChart({ chart }: ReportChartProps) {
  const columns = chart.table?.columnNames ?? [];
  const rows = chart.table?.rows ?? [];

  return (
    <ScrollableTable>
      <StyledTable>
        <thead>
          <StyledTableHeadRow>
            {columns.map((column) => (
              <StyledTableHeadCell key={column}>{formatColumnName(column)}</StyledTableHeadCell>
            ))}
          </StyledTableHeadRow>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <StyledTableBodyRow key={rowIndex}>
              {(row.values ?? []).map((value, columnIndex) => (
                <StyledTableBodyCell
                  key={columns[columnIndex] ?? columnIndex}
                  $style={{ textAlign: isTextCell(value) ? 'left' : 'right' }}
                >
                  {formatCell(value)}
                </StyledTableBodyCell>
              ))}
            </StyledTableBodyRow>
          ))}
        </tbody>
      </StyledTable>
    </ScrollableTable>
  );
}

const ScrollableTable = styled('div', { overflowX: 'auto' });

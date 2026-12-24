import { DataTable } from '../components/data-table';

import type { TableChart as TableSpec } from '../api/types';

function show(value: string | number): string {
  if (typeof value === 'string') return value;
  return Number.isInteger(value) ? value.toLocaleString('en-US') : value.toFixed(3);
}

export function TableChart({ chart }: { chart: TableSpec }) {
  const columns = chart.columns.map((header, index) => ({
    header,
    cell: (row: (string | number)[]) => show(row[index]),
    align: index === 0 ? ('left' as const) : ('right' as const),
  }));
  return (
    <DataTable
      caption={chart.title}
      columns={columns}
      rows={chart.rows}
      rowKey={(row) => String(row[0])}
    />
  );
}

import { useState } from 'react';
import { Checkbox } from 'baseui/checkbox';

import { DataTable } from '../components/data-table';
import { formatKpi } from '../components/format';
import { allKpis, bestRuns, formatDifference, kpiValue } from './runs';

import type { ReportKpi } from '../api/types';
import type { Column } from '../components/data-table';
import type { ChartProps } from './chart-panel';

/** Every KPI of every evaluation; a star marks the best value of each row. */
export function KpiTable({ runs, baseline }: ChartProps) {
  const kpis = allKpis(runs);
  const [onlyDifferent, setOnlyDifferent] = useState(false);
  const isDifferent = (kpi: ReportKpi) =>
    new Set(runs.map((run) => formatKpi(kpiValue(run, kpi.name), kpi.unit))).size > 1;
  const columns: Column<ReportKpi>[] = [
    { header: 'KPI', cell: (kpi) => kpi.label },
    ...runs.map((run) => ({
      header: run.label,
      align: 'right' as const,
      cell: (kpi: ReportKpi) => {
        const value = kpiValue(run, kpi.name);
        const reference = kpiValue(baseline, kpi.name);
        const text = formatKpi(value, kpi.unit);
        return (
          <span style={{ whiteSpace: 'nowrap' }}>
            {run.id !== baseline.id && value !== null && reference !== null && (
              <span style={{ marginRight: 8, color: '#56707a' }}>
                {formatDifference(value - reference, kpi.unit)}
              </span>
            )}
            {bestRuns(kpi, runs).includes(run) ? <strong>{text} ★</strong> : text}
          </span>
        );
      },
    })),
  ];
  return (
    <>
      <div style={{ marginBottom: 16 }}>
        <Checkbox
          checked={onlyDifferent}
          onChange={(event) => setOnlyDifferent(event.currentTarget.checked)}
        >
          Show only the KPIs that differ
        </Checkbox>
      </div>
      <DataTable
        caption="KPIs side by side"
        columns={columns}
        rows={onlyDifferent ? kpis.filter(isDifferent) : kpis}
        rowKey={(kpi) => kpi.name}
      />
    </>
  );
}

import { useMemo, useState } from 'react';

import { Plot } from '../charts/plot';
import { Panel } from '../components/layout';
import { PickOne } from '../tools/maps/map-filters';
import { NothingToDraw } from './chart-panel';
import { kpiValue, qualityKpis } from './runs';

import type { ReportKpi } from '../api/types';
import type { ChartProps } from './chart-panel';

/** Two KPIs against each other, with a point for each run. */
export function KpiScatter({ runs, highlight }: ChartProps) {
  const kpis = useMemo(() => qualityKpis(runs), [runs]);
  const [chosen, setChosen] = useState({ x: '', y: '' });
  const find = (name: string, otherwise: string[]) =>
    kpis.find((k) => k.name === name) ?? kpis.find((k) => otherwise.includes(k.name));
  const x: ReportKpi | undefined = find(chosen.x, ['recall']) ?? kpis[0];
  const y: ReportKpi | undefined = find(chosen.y, ['precision']) ?? kpis[1];

  const data = useMemo(
    () =>
      (x && y ? runs : []).map((run) => ({
        type: 'scatter' as const,
        mode: 'markers' as const,
        name: run.label,
        x: [kpiValue(run, x.name)],
        y: [kpiValue(run, y.name)],
        opacity: highlight === undefined || highlight === run.id ? 1 : 0.2,
        marker: { color: run.color, size: 16, line: { color: '#FFFFFF', width: 2 } },
      })),
    [runs, x, y, highlight]
  );
  if (!x || !y) return <NothingToDraw>These evaluations have fewer than two KPIs.</NothingToDraw>;

  const options = kpis.map((k) => ({ id: k.name, label: k.label }));
  const format = (kpi: ReportKpi) => (kpi.unit === 'number' ? undefined : '.1%');

  return (
    <Panel>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 16 }}>
        <PickOne
          id="scatter-x"
          label="Horizontal"
          options={options}
          value={x.name}
          onPick={(id) => setChosen({ x: id, y: y.name })}
        />
        <PickOne
          id="scatter-y"
          label="Vertical"
          options={options}
          value={y.name}
          onPick={(id) => setChosen({ x: x.name, y: id })}
        />
      </div>
      <Plot
        label={`${y.label} against ${x.label}`}
        data={data}
        xTitle={x.label}
        yTitle={y.label}
        xFormat={format(x)}
        yFormat={format(y)}
        hasLegend
        hover="closest"
      />
    </Panel>
  );
}

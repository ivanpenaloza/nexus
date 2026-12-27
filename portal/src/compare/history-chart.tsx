import { useMemo, useState } from 'react';

import { useHistory } from '../api/hooks';
import { Plot } from '../charts/plot';
import { Loaded } from '../components/layout';
import { REFERENCE_LINE } from '../theme/chart-colors';
import { PickOne } from '../tools/maps/map-filters';
import { ChartPanel, NothingToDraw } from './chart-panel';
import { canBeBetter } from './runs';

import type { Data } from 'plotly.js-dist-min';
import type { History, HistoryEvaluation, KpiHead } from '../api/types';
import type { ChartProps } from './chart-panel';
import type { Run } from './runs';

/** A KPI over time: every evaluation of the model, not only the ones being compared. */
export function HistoryCharts({ projectKey, runs, highlight }: ChartProps) {
  const models = [...new Map(runs.map((r) => [r.evaluation.model, r.evaluation.model_name]))];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      {models.map(([model, name]) => (
        <OfModel
          key={model}
          projectKey={projectKey}
          model={model}
          name={name}
          runs={runs.filter((run) => run.evaluation.model === model)}
          highlight={highlight}
        />
      ))}
    </div>
  );
}

type ModelProps = {
  projectKey: string;
  model: string;
  name: string;
  runs: Run[];
  highlight: number | undefined;
};

function OfModel(props: ModelProps) {
  const history = useHistory(props.projectKey, props.model);
  return <Loaded query={history}>{(loaded) => <OverTime {...props} history={loaded} />}</Loaded>;
}

function OverTime(props: ModelProps & { history: History }) {
  const { model, name, runs, highlight, history } = props;
  const [chosen, setChosen] = useState('');
  const kpis = history.kpis.filter(canBeBetter);
  const kpi = kpis.find((k) => k.name === chosen) ?? kpis[0];
  const dated = useMemo(() => history.evaluations.filter((e) => e.data_from), [history]);
  const hasLine = new Set(dated.map((e) => e.data_from)).size > 1;
  const data = useMemo(
    () => (kpi && hasLine ? drawHistory(dated, kpi, runs, highlight) : []),
    [dated, hasLine, kpi, runs, highlight]
  );
  if (!kpi || !hasLine) {
    return <NothingToDraw>{name} needs evaluations on records of two or more dates.</NothingToDraw>;
  }
  return (
    <ChartPanel
      title={`${kpi.label} of ${name}, over time`}
      about="A line for each version. The large points are the evaluations you are comparing."
    >
      <div style={{ display: 'flex', marginBottom: 16 }}>
        <PickOne
          id={`history-kpi-${model}`}
          label="Show"
          options={kpis.map((k) => ({ id: k.name, label: k.label }))}
          value={kpi.name}
          onPick={setChosen}
        />
      </div>
      <Plot
        label={`${kpi.label} of ${name} over time`}
        data={data}
        xTitle="First day of the records"
        yTitle={kpi.label}
        yFormat={kpi.unit === 'number' ? undefined : '.1%'}
        hasLegend
        hover="closest"
      />
    </ChartPanel>
  );
}

function drawHistory(
  dated: HistoryEvaluation[],
  kpi: KpiHead,
  runs: Run[],
  highlight: number | undefined
): Data[] {
  const dates = dated.map((e) => e.data_from!);
  const versions = [...new Set(dated.map((e) => e.version))];
  const lines = versions.map((version): Data => {
    const points = dated.filter((e) => e.version === version);
    return {
      type: 'scatter',
      mode: 'lines+markers',
      name: version === null ? 'Without a version' : `Version ${version}`,
      x: points.map((e) => e.data_from!),
      y: points.map((e) => e.kpis[kpi.name] ?? null),
      line: {
        color: runs.find((run) => run.evaluation.version === version)?.color ?? REFERENCE_LINE,
        width: 2,
      },
      marker: { size: 6 },
    };
  });
  // The limits of the newest evaluation are the ones in force.
  const limits = dated[dated.length - 1].checks
    .filter((check) => check.kpi === kpi.name)
    .map((check): Data => ({
      type: 'scatter',
      mode: 'lines',
      name: `Limit (${check.operator} ${kpi.unit === 'number' ? check.threshold : `${+(check.threshold * 100).toFixed(2)}%`})`,
      x: [dates[0], dates[dates.length - 1]],
      y: [check.threshold, check.threshold],
      line: { color: '#b80023', width: 1.5, dash: 'dash' },
      hoverinfo: 'skip',
    }));
  const compared = runs.flatMap((run): Data[] => {
    const point = dated.find((e) => e.id === run.id);
    if (!point) return [];
    return [
      {
        type: 'scatter',
        mode: 'markers',
        name: run.label,
        x: [point.data_from!],
        y: [point.kpis[kpi.name] ?? null],
        opacity: highlight === undefined || highlight === run.id ? 1 : 0.2,
        marker: { color: run.color, size: 15, line: { color: '#FFFFFF', width: 2 } },
      },
    ];
  });
  return [...lines, ...limits, ...compared];
}

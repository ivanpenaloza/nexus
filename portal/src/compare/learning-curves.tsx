import { useMemo } from 'react';

import { useTrainingCurves } from '../api/hooks';
import { Plot } from '../charts/plot';
import { Loading, Problem } from '../components/layout';
import { ChartGrid, ChartPanel, NothingToDraw } from './chart-panel';
import { WithoutRun, withRuns, WithTraining } from './with-training';

import type { Data } from 'plotly.js-dist-min';
import type { TrainingCurve } from '../api/types';
import type { ChartProps } from './chart-panel';
import type { TrainedVersion } from './with-training';

/** How each version learned: a line for the records it learned from and one for the others. */
export function LearningCurves({ projectKey, runs, highlight }: ChartProps) {
  return (
    <WithTraining projectKey={projectKey} runs={runs}>
      {(model, versions, training) => {
        const trained = withRuns(versions, training);
        return (
          <>
            {trained.length > 0 && (
              <CurvesOf
                projectKey={projectKey}
                model={model}
                versions={trained}
                highlight={highlight}
              />
            )}
            <WithoutRun projectKey={projectKey} versions={versions} trained={trained} />
          </>
        );
      }}
    </WithTraining>
  );
}

const MEASURES: Record<string, string> = {
  auc: 'AUC (higher is better)',
  logloss: 'Log loss (lower is better)',
  rmse: 'RMSE (lower is better)',
  mae: 'MAE (lower is better)',
  loss: 'Loss (lower is better)',
};
const PART = /^(train|training|val|valid|validation|eval|test)[_\-/](.+)$/;

/** "val_auc" is the measure "auc" on the records kept aside. */
function readName(name: string): { measure: string; isTraining: boolean } {
  const [, part, measure] = PART.exec(name) ?? [];
  return { measure: measure ?? name, isTraining: part?.startsWith('train') ?? false };
}

function CurvesOf(props: {
  projectKey: string;
  model: string;
  versions: TrainedVersion[];
  highlight: number | undefined;
}) {
  const { versions } = props;
  const answers = useTrainingCurves(
    props.projectKey,
    props.model,
    versions.map((v) => v.trained.id)
  );
  const failed = answers.find((a) => a.error);
  if (failed) return <Problem error={failed.error} />;
  if (answers.some((a) => a.isPending)) return <Loading />;

  const curves = versions.flatMap((version, i) =>
    (answers[i].data ?? []).map((curve) => ({ version, curve, ...readName(curve.name) }))
  );
  const measures = [...new Set(curves.map((c) => c.measure))];
  if (!measures.length) {
    return <NothingToDraw>These training runs did not record how they learned.</NothingToDraw>;
  }
  return (
    <ChartGrid narrowest={480}>
      {measures.map((measure) => (
        <MeasureChart
          key={measure}
          title={MEASURES[measure] ?? measure}
          curves={curves.filter((c) => c.measure === measure)}
          highlight={props.highlight}
        />
      ))}
    </ChartGrid>
  );
}

function MeasureChart(props: {
  title: string;
  curves: { version: TrainedVersion; curve: TrainingCurve; isTraining: boolean }[];
  highlight: number | undefined;
}) {
  const { title, curves, highlight } = props;
  // The curves are read again on every draw; these say whether anything changed.
  const content = curves.map((c) => `${c.version.key}|${c.version.color}|${c.curve.name}`).join();
  const data = useMemo<Data[]>(
    () =>
      curves.map(({ version, curve, isTraining }) => {
        const isOn = highlight === undefined || version.runs.some((run) => run.id === highlight);
        return {
          type: 'scatter',
          mode: 'lines',
          name: `${version.label}, ${isTraining ? 'training' : 'validation'}`,
          x: curve.steps,
          y: curve.values,
          opacity: isOn ? 1 : 0.15,
          line: { color: version.color, width: 2, dash: isTraining ? 'dot' : 'solid' },
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content, highlight]
  );
  return (
    <ChartPanel title={title}>
      <Plot
        label={`Learning curves: ${title}`}
        data={data}
        xTitle="Trees"
        yTitle={title.replace(/ \(.*/, '')}
        hasLegend
        hover="x unified"
      />
    </ChartPanel>
  );
}

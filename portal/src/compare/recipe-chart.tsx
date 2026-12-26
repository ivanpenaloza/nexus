import { RecipeFinder } from './recipe/recipe-finder';
import { WithTraining } from './with-training';

import type { ChartProps } from './chart-panel';

/** The recipe finder, on the records of the evaluations being compared. */
export function RecipeChart({ projectKey, runs, baseline, highlight }: ChartProps) {
  const pointed = runs.find((run) => run.id === highlight)?.evaluation;
  return (
    <WithTraining projectKey={projectKey} runs={runs}>
      {(model, versions, training) => (
        <RecipeFinder
          runs={training.runs}
          kpis={training.kpis}
          file={
            [baseline, ...versions.flatMap((v) => v.runs)].find(
              ({ evaluation: e }) =>
                e.model === model &&
                training.runs.filter((run) => e.filename in run.results).length > versions.length
            )?.evaluation.filename
          }
          version={pointed?.model === model ? pointed.version : undefined}
        />
      )}
    </WithTraining>
  );
}

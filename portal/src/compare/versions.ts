import type { Run } from './runs';

/** A version of a model, with the evaluations being compared that measured it. */
export type ComparedVersion = {
  key: string;
  label: string;
  model: string;
  version: number;
  /** The colour of the first of its evaluations. */
  color: string;
  runs: Run[];
};

/** What belongs to a version, such as its settings, is the same in all its evaluations. */
export function versionsOf(runs: Run[]): ComparedVersion[] {
  const isOneModel = new Set(runs.map((run) => run.evaluation.model)).size === 1;
  const found = new Map<string, ComparedVersion>();
  for (const run of runs) {
    const { model, model_name, version } = run.evaluation;
    if (version === null) continue;
    const key = `${model}|${version}`;
    const entry = found.get(key) ?? {
      key,
      label: isOneModel ? `Version ${version}` : `${model_name} v${version}`,
      model,
      version,
      color: run.color,
      runs: [],
    };
    entry.runs.push(run);
    found.set(key, entry);
  }
  return [...found.values()];
}

/** The versions of each model, for what is asked for one model at a time. */
export function byModel(
  versions: ComparedVersion[]
): { model: string; versions: ComparedVersion[] }[] {
  return [...new Set(versions.map((v) => v.model))].map((model) => ({
    model,
    versions: versions.filter((v) => v.model === model),
  }));
}

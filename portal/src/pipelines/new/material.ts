import type { NewPipeline, PipelineChoices } from '../types';
import type { Kind } from './kind-choice';

/** What the pipeline works with, as it was picked. Empty where nothing was. */
export type Material = { model: string; version: string; baseline: string; evaluation: string };
export const NOTHING: Material = { model: '', version: '', baseline: '', evaluation: '' };

export function whyNotOf(choices: PipelineChoices): Partial<Record<Kind, string>> {
  const forModel = !choices.can_score
    ? "There is no connection to the bank's data yet, so only sample projects can score and train."
    : modelsOf(choices).length
      ? undefined
      : 'No model of this project has a version with its file yet.';
  return {
    ...(forModel ? { score: forModel, train: forModel } : {}),
    ...(choices.evaluations.length ? {} : { repeat: 'This project has no evaluation yet.' }),
  };
}

/** Models with their versions, newest first, that have a file to score with. */
export const modelsOf = (choices: PipelineChoices) =>
  choices.models
    .map((model) => ({
      ...model,
      versions: model.versions
        .filter((version) => version.has_file)
        .sort((a, b) => b.number - a.number),
    }))
    .filter((model) => model.versions.length > 0);

/** What is picked, with the first of each list where nothing is. */
export function pickedOf(material: Material, choices: PipelineChoices) {
  const models = modelsOf(choices);
  const model = models.find(({ key }) => key === material.model) ?? models[0];
  const version =
    model?.versions.find(({ number }) => String(number) === material.version) ?? model?.versions[0];
  const baseline = model?.versions.find(
    ({ number }) => String(number) === material.baseline && number !== version?.number
  );
  const evaluation =
    choices.evaluations.find(({ id }) => String(id) === material.evaluation) ??
    choices.evaluations[0];
  return { models, model, version, baseline, evaluation };
}

type Made = Pick<NewPipeline, 'model' | 'version' | 'baseline' | 'evaluation'>;

/** The part of the new pipeline that says what it works with. */
export function readMaterial(
  kind: Kind,
  material: Material,
  choices: PipelineChoices
): Made | null {
  const { model, version, baseline, evaluation } = pickedOf(material, choices);
  if (kind === 'repeat') return evaluation ? { evaluation: evaluation.id } : null;
  if (!model || !version) return null;
  if (kind === 'train') return { model: model.key };
  return {
    model: model.key,
    version: version.number,
    ...(baseline ? { baseline: baseline.number } : {}),
  };
}

import { useStyletron } from 'baseui';

import { ChoiceField } from './fields';
import { pickedOf } from './material';

import type { PipelineChoices } from '../types';
import type { Kind } from './kind-choice';
import type { Material } from './material';

const NONE = { id: '', label: 'No other version' };

/** The model and its versions, or the evaluation, that the pipeline works with. */
export function MaterialFields(props: {
  kind: Kind;
  choices: PipelineChoices;
  material: Material;
  onChange: (material: Material) => void;
}) {
  const [css] = useStyletron();
  const { kind, material } = props;
  const change = (part: Partial<Material>) => props.onChange({ ...material, ...part });
  const { models, model, version, baseline, evaluation } = pickedOf(material, props.choices);
  if (kind === 'repeat')
    return (
      <ChoiceField
        label="Evaluation"
        caption="Its file, its columns and its thresholds stay the same."
        options={props.choices.evaluations.map(({ id, name, model_name, filename }) => ({
          id: String(id),
          label: `${name}, ${model_name} (${filename})`,
        }))}
        value={String(evaluation?.id ?? '')}
        onChange={(id) => change({ evaluation: id })}
      />
    );
  const versions = (model?.versions ?? []).map(({ number, stage }) => ({
    id: String(number),
    label: `Version ${number}, ${stage}`,
  }));
  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
        gap: '0 16px',
      })}
    >
      <ChoiceField
        label="Model"
        options={models.map(({ key, name }) => ({ id: key, label: name }))}
        value={model?.key ?? ''}
        onChange={(id) => change({ model: id, version: '', baseline: '' })}
      />
      {kind === 'score' && (
        <>
          <ChoiceField
            label="Version"
            options={versions}
            value={String(version?.number ?? '')}
            onChange={(id) => change({ version: id })}
          />
          <ChoiceField
            label="Compare with (optional)"
            options={[NONE, ...versions.filter(({ id }) => id !== String(version?.number))]}
            value={String(baseline?.number ?? '')}
            onChange={(id) => change({ baseline: id })}
          />
        </>
      )}
    </div>
  );
}

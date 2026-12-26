import { useState } from 'react';
import { useStyletron } from 'baseui';
import { useNavigate } from 'react-router-dom';

import { INK, Question } from '../parts';
import { controlPath } from '../paths';
import { idOf } from './day';

import type { Pipeline } from '../types';

/** Asks which pipeline should run past days, then opens its form. */
export function PastQuestion(props: { pipelines: Pipeline[]; onClose: () => void }) {
  const [css] = useStyletron();
  const navigate = useNavigate();
  const [chosen, setChosen] = useState(props.pipelines[0]);
  return (
    <Question
      title="Run past days"
      confirm="Continue"
      isSaving={false}
      error={null}
      onClose={props.onClose}
      onConfirm={() => navigate(controlPath(chosen.project, chosen.key, { do: 'past' }))}
    >
      <fieldset className={css({ margin: 0, padding: 0, border: 0 })}>
        <legend className={css({ padding: '0 0 6px' })}>Which pipeline?</legend>
        {props.pipelines.map((pipeline) => (
          <label
            key={idOf(pipeline)}
            className={css({ display: 'flex', gap: '10px', padding: '8px 0', cursor: 'pointer' })}
          >
            <input
              type="radio"
              name="past-pipeline"
              checked={pipeline === chosen}
              onChange={() => setChosen(pipeline)}
            />
            <span>
              <strong className={css({ fontWeight: 600, color: INK.strong })}>
                {pipeline.name}
              </strong>
              <br />
              <span className={css({ fontSize: '14px', color: INK.soft })}>
                {pipeline.project_name}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
    </Question>
  );
}

import { dayAndClock } from '../time';
import { CHECK, Note } from './ui';

import type { Pipeline } from '../types';

/** A paused pipeline holds the runs that are asked for, so it asks what to do with the pause. */
export function PauseChoice(props: {
  pipeline: Pipeline;
  turnsOn: boolean;
  onChange: (turnsOn: boolean) => void;
}) {
  const { wanted, paused_by: by, paused_at: at, schedule, timezone } = props.pipeline;
  const isPausing = wanted === 'pausing';
  const who = [by && `by ${by}`, at && dayAndClock(at, Date.now(), timezone)].filter(Boolean);
  const options = [
    {
      turnsOn: true,
      label: 'Turn it on and run.',
      help: isPausing
        ? 'It no longer pauses when its run ends.'
        : schedule
          ? 'The schedule starts again. The latest run it missed starts at once, older ones do not.'
          : '',
    },
    {
      turnsOn: false,
      label: isPausing ? 'Let it pause.' : 'Keep it paused.',
      help: 'The new run waits until someone turns the pipeline on.',
    },
  ];
  return (
    <Note tone="quiet">
      <strong>{isPausing ? 'This pipeline is about to pause.' : 'This pipeline is paused.'}</strong>
      {who.length > 0 && !isPausing ? ` Paused ${who.join(', ')}.` : ''}
      <div role="radiogroup" aria-label="What to do with the pause">
        {options.map((option) => (
          <label key={option.label} style={{ display: 'flex', gap: 9, padding: '4px 0' }}>
            <input
              type="radio"
              name="pause"
              checked={props.turnsOn === option.turnsOn}
              onChange={() => props.onChange(option.turnsOn)}
              style={CHECK}
            />
            <span>
              {option.label} {option.help}
            </span>
          </label>
        ))}
      </div>
    </Note>
  );
}

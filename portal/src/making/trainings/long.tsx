import { useId } from 'react';
import { useStyletron } from 'baseui';
import { Checkbox } from 'baseui/checkbox';

import { useNow } from '../../pipelines/hooks';
import { isMoving } from '../hooks';
import { factsOf } from './words';

import type { Training } from '../types';

const QUIET = { fontSize: '14px', lineHeight: '20px', color: '#56707A' };

/** Beside Train, only where there is a machine for long trainings. */
export function LongChoice(props: {
  isLong: boolean;
  isDisabled: boolean;
  onSay: (isLong: boolean) => void;
}) {
  const [css] = useStyletron();
  const help = useId();
  return (
    <div
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '0 10px',
        minHeight: '24px',
      })}
    >
      <Checkbox
        checked={props.isLong}
        disabled={props.isDisabled}
        aria-describedby={help}
        onChange={(event) => props.onSay(event.currentTarget.checked)}
      >
        Long training
      </Checkbox>
      <span id={help} className={css(QUIET)}>
        It runs on its own machine, also at night and at weekends. That machine takes a few minutes
        to turn on.
      </span>
    </div>
  );
}

/** Quiet words under a training: that it is long, and how safe what it learned is. */
export function LongFacts(props: {
  training: Training;
  /** So that a table with many columns does not leave one word in each line. */
  minWidth?: number;
}) {
  const { training } = props;
  const [css] = useStyletron();
  // "4 min ago" grows also while the API has nothing new to say.
  const now = useNow(isMoving(training) && Boolean(training.saved_at));
  const facts = factsOf(training, now);
  if (!facts.length) return null;
  return (
    <span
      className={css({ ...QUIET, display: 'flex', flexWrap: 'wrap', gap: '2px 14px' })}
      style={{ minWidth: props.minWidth }}
    >
      {facts.map((fact) => (
        <span key={fact}>{fact}</span>
      ))}
    </span>
  );
}

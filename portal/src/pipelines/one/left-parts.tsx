import { useStyletron } from 'baseui';

import { INK } from '../parts';
import { FOCUS, PADDING, Picker } from './ui';
import { runName } from './words';

import type { ReactNode } from 'react';
import type { RunBrief } from '../types';

/** The quiet row under a view: what its marks mean. */
export function Foot({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '6px 16px',
        minHeight: '36px',
        boxSizing: 'border-box',
        padding: `6px ${PADDING}px`,
        borderTop: '1px solid #EDF2F4',
        fontSize: '13px',
        lineHeight: '18px',
        color: INK.soft,
      })}
    >
      {children}
    </div>
  );
}

function Step(props: {
  label: string;
  path: string;
  to?: number;
  onChoose: (run: number) => void;
}) {
  const [css] = useStyletron();
  const { to } = props;
  return (
    <button
      type="button"
      aria-label={props.label}
      disabled={to === undefined}
      onClick={() => to !== undefined && props.onChoose(to)}
      className={css({
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '36px',
        height: '36px',
        border: 0,
        borderRadius: '18px',
        backgroundColor: 'transparent',
        color: '#003746',
        cursor: 'pointer',
        ':hover': { backgroundColor: '#EDF6F7' },
        ':disabled': { opacity: 0.35, cursor: 'default' },
        ':focus-visible': FOCUS,
      })}
    >
      <svg
        aria-hidden
        width="14"
        height="14"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={props.path} />
      </svg>
    </button>
  );
}

/** Chooses the run that a view draws. `allowsNone` adds a choice without a run. */
export function RunPicker(props: {
  /** Oldest first. */
  runs: RunBrief[];
  run?: number;
  allowsNone?: boolean;
  onChoose: (run?: number) => void;
}) {
  const [css] = useStyletron();
  const { runs, run, allowsNone, onChoose } = props;
  const at = runs.findIndex((one) => one.number === run);
  const earlier = at < 0 ? runs[runs.length - 1]?.number : runs[at - 1]?.number;
  const options = runs.map((one) => ({ id: String(one.number), label: runName(one) })).reverse();
  if (run !== undefined && at < 0) options.push({ id: String(run), label: `Run ${run}` });
  if (allowsNone) options.unshift({ id: '', label: 'No run, only the order' });
  return (
    <div className={css({ display: 'flex', alignItems: 'center', gap: '4px' })}>
      <Step label="Earlier run" path="M8 2L4 6l4 4" to={earlier} onChoose={onChoose} />
      <Picker
        label="Run"
        value={run === undefined ? '' : String(run)}
        options={options}
        onChange={(value) => onChoose(value ? Number(value) : undefined)}
      />
      <Step
        label="Later run"
        path="M4 2l4 4-4 4"
        to={at < 0 ? undefined : runs[at + 1]?.number}
        onChoose={onChoose}
      />
    </div>
  );
}

import { useStyletron } from 'baseui';

import { INK } from '../parts';

import type { NewPipeline } from '../types';

export type Kind = NewPipeline['kind'];

const CHOSEN = '#0B5CAD';
const KINDS: { id: Kind; label: string; about: string; icon: string }[] = [
  {
    id: 'score',
    label: 'Score every day',
    about: 'A version of a model scores the customers of each day.',
    icon: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8.5 15l2.5 2.5 4.5-4.5',
  },
  {
    id: 'train',
    label: 'Train a new version',
    about: 'A model learns again from the newest data.',
    icon: 'M4 20V4M4 20h16M7 16l4-5 3 3 5-8M15 6h4v4',
  },
  {
    id: 'repeat',
    label: 'Repeat an evaluation',
    about: 'One that exists is worked out again, for any kind of model.',
    icon: 'M19 12a7 7 0 1 1-2.2-5.1M19 3v5h-5',
  },
];

/** What the new pipeline does. A kind that is not possible stays there, with the reason. */
export function KindChoice(props: {
  value: Kind | undefined;
  whyNot: Partial<Record<Kind, string>>;
  onPick: (kind: Kind) => void;
}) {
  const [css, theme] = useStyletron();
  return (
    <fieldset className={css({ margin: '0 0 20px', padding: 0, border: 0 })}>
      <legend className={css({ ...theme.typography.LabelSmall, padding: '0 0 8px' })}>
        What it does
      </legend>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '12px',
        })}
      >
        {KINDS.map(({ id, label, about, icon }) => {
          const isOn = id === props.value;
          const why = props.whyNot[id];
          return (
            <label
              key={id}
              className={css({
                position: 'relative',
                display: 'block',
                padding: '14px 16px',
                borderRadius: '14px',
                cursor: why ? 'not-allowed' : 'pointer',
                fontSize: '14px',
                lineHeight: '20px',
                color: INK.soft,
                backgroundColor: why ? '#F4F7F8' : '#FFFFFF',
                boxShadow: `0 0 0 ${isOn ? `3px ${CHOSEN}` : '1px #BCD2D9'}`,
                ':focus-within': { outline: `3px solid ${CHOSEN}`, outlineOffset: '4px' },
              })}
            >
              <input
                type="radio"
                name="pipeline-kind"
                checked={isOn}
                disabled={Boolean(why)}
                aria-label={label}
                aria-describedby={`pipeline-kind-${id}`}
                onChange={() => props.onPick(id)}
                className={css({ position: 'absolute', opacity: 0 })}
              />
              <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden>
                <path
                  d={icon}
                  fill="none"
                  stroke={why ? '#8FA5AD' : '#00707F'}
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <strong
                className={css({
                  display: 'block',
                  margin: '6px 0 2px',
                  fontSize: '15px',
                  color: why ? INK.faint : INK.strong,
                })}
              >
                {label}
              </strong>
              <span id={`pipeline-kind-${id}`}>{why ?? about}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

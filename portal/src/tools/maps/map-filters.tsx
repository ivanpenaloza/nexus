import { useStyletron } from 'baseui';
import { Select } from 'baseui/select';

import type { ReactNode } from 'react';
import type { Step } from './places';

export type Choice = { id: string; label: string };

const LABEL = { fontSize: '13px', lineHeight: '18px', fontWeight: 600 } as const;
const FOCUS_RING = { outline: '3px solid #0B5CAD', outlineOffset: '2px' };

/** A label above a control. */
function Field(props: { id: string; label: ReactNode; width: string; children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <div className={css({ flex: props.width, minWidth: 0, maxWidth: '100%' })}>
      <div
        id={props.id}
        className={css({ ...LABEL, color: theme.colors.contentSecondary, marginBottom: '5px' })}
      >
        {props.label}
      </div>
      {props.children}
    </div>
  );
}

export function PickOne(props: {
  id: string;
  label: string;
  options: Choice[];
  value: string;
  onPick: (id: string) => void;
}) {
  return (
    <Field id={`${props.id}-label`} label={props.label} width="0 1 230px">
      <Select
        id={props.id}
        aria-labelledby={`${props.id}-label`}
        options={props.options}
        value={props.options.filter((o) => o.id === props.value)}
        onChange={({ value }) => props.onPick(String(value[0]?.id))}
        clearable={false}
        searchable={false}
      />
    </Field>
  );
}

/** A row of buttons of which one is on. */
export function Switch(props: {
  id: string;
  label: string;
  options: Choice[];
  value: string;
  onPick: (id: string) => void;
}) {
  const [css, theme] = useStyletron();
  return (
    <Field id={props.id} label={props.label} width="0 1 auto">
      <div
        role="group"
        aria-labelledby={props.id}
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          padding: '4px',
          borderRadius: '24px',
          backgroundColor: theme.colors.backgroundTertiary,
        })}
      >
        {props.options.map((option) => {
          const isOn = option.id === props.value;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={isOn}
              onClick={() => props.onPick(option.id)}
              className={css({
                ...theme.typography.LabelSmall,
                minHeight: '40px',
                padding: '0 16px',
                borderWidth: 0,
                borderRadius: '20px',
                cursor: 'pointer',
                color: isOn ? theme.colors.contentPrimary : '#3D5C65',
                backgroundColor: isOn ? theme.colors.backgroundPrimary : 'transparent',
                boxShadow: isOn ? theme.lighting.shadow400 : 'none',
                ':hover': { color: theme.colors.contentPrimary },
                ':focus-visible': FOCUS_RING,
              })}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

const MOST_TICKS = 8;

/** The month slider with its play button. */
export function StepSlider(props: {
  word: string;
  steps: Step[];
  index: number;
  isPlaying: boolean;
  onMove: (index: number) => void;
  onPlay: () => void;
}) {
  const [css, theme] = useStyletron();
  const { steps, index, word, isPlaying } = props;
  const last = steps.length - 1;
  const every = Math.ceil(steps.length / MOST_TICKS);
  const playLabel = isPlaying ? 'Pause' : `Play every ${word.toLowerCase()}`;
  const track = { height: '6px', borderRadius: '3px', backgroundColor: '#BCD2D9' };
  const thumb = {
    boxSizing: 'border-box',
    width: '22px',
    height: '22px',
    borderRadius: '50%',
    backgroundColor: '#00707F',
    border: '3px solid #ffffff',
    boxShadow: '0 0 0 1px #00707F',
  } as const;

  return (
    <Field
      id="map-step-label"
      width="1 1 300px"
      label={
        <>
          {word}:{' '}
          <span className={css({ color: theme.colors.contentPrimary })}>{steps[index].label}</span>
        </>
      }
    >
      {last > 0 && (
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            minHeight: '48px',
          })}
        >
          <button
            type="button"
            aria-label={playLabel}
            title={playLabel}
            onClick={props.onPlay}
            className={css({
              flex: 'none',
              width: '44px',
              height: '44px',
              padding: 0,
              borderWidth: 0,
              borderRadius: '50%',
              cursor: 'pointer',
              backgroundColor: theme.colors.buttonPrimaryFill,
              ':hover': { backgroundColor: theme.colors.buttonPrimaryHover },
              ':focus-visible': FOCUS_RING,
            })}
          >
            <svg aria-hidden width="16" height="16" viewBox="0 0 16 16">
              <path
                d={isPlaying ? 'M4 2.5h3v11H4zM9 2.5h3v11H9z' : 'M4.5 2.5v11l9-5.5z'}
                fill="#fff"
              />
            </svg>
          </button>
          <div className={css({ flex: '1 1 0', minWidth: 0 })}>
            <input
              type="range"
              aria-label={word}
              aria-valuetext={steps[index].label}
              min={0}
              max={last}
              step={1}
              value={index}
              onChange={(event) => props.onMove(Number(event.currentTarget.value))}
              className={css({
                // Chrome, Edge and Safari take the drawn handle; Firefox only the colour.
                '-webkit-appearance': 'none',
                accentColor: '#00707F',
                display: 'block',
                width: '100%',
                height: '24px',
                margin: 0,
                cursor: 'pointer',
                backgroundColor: 'transparent',
                ':focus-visible': FOCUS_RING,
                '::-webkit-slider-runnable-track': track,
                '::-webkit-slider-thumb': { ...thumb, appearance: 'none', marginTop: '-8px' },
              })}
            />
            {/* The names sit under the centre of the round handle, 11px from each end. */}
            <div
              aria-hidden
              className={css({ position: 'relative', height: '18px', margin: '0 11px' })}
            >
              {steps.map((step, i) =>
                // Counted from the end, so that the newest one always has its name.
                (last - i) % every === 0 ? (
                  <span
                    key={step.key}
                    className={css({
                      ...LABEL,
                      position: 'absolute',
                      left: `${(i / last) * 100}%`,
                      transform: `translateX(-${i === 0 ? 0 : i === last ? 100 : 50}%)`,
                      marginLeft: i === 0 ? '-11px' : i === last ? '11px' : 0,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      maxWidth: '96px',
                      fontWeight: i === index ? 800 : 600,
                      color: i === index ? theme.colors.contentPrimary : '#3D5C65',
                    })}
                  >
                    {step.tick}
                  </span>
                ) : null
              )}
            </div>
          </div>
        </div>
      )}
    </Field>
  );
}

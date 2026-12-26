import { useStyletron } from 'baseui';

import type { ReactNode } from 'react';

const CHOSEN = '#0B5CAD';

export type PictureOption<T extends string> = {
  id: T;
  label: string;
  /** What people use it for. */
  answers: string;
  picture: ReactNode;
};

/** Choosing one thing by its picture, the way Excel offers its charts. */
export function PictureChoice<T extends string>(props: {
  name: string;
  legend: string;
  options: PictureOption<T>[];
  value: T | undefined;
  onPick: (id: T) => void;
}) {
  const [css, theme] = useStyletron();
  return (
    <fieldset className={css({ margin: '0 0 20px', padding: 0, borderWidth: 0 })}>
      <legend className={css({ ...theme.typography.LabelMedium, marginBottom: '10px' })}>
        {props.legend}
      </legend>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: '14px',
        })}
      >
        {props.options.map(({ id, label, answers, picture }) => {
          const isOn = id === props.value;
          return (
            <label
              key={id}
              className={css({
                position: 'relative',
                display: 'block',
                overflow: 'hidden',
                borderRadius: '14px',
                cursor: 'pointer',
                backgroundColor: theme.colors.backgroundPrimary,
                boxShadow: `0 0 0 ${isOn ? `3px ${CHOSEN}` : '1px #BCD2D9'}`,
                ':hover': { boxShadow: `0 0 0 ${isOn ? '3px' : '2px'} ${CHOSEN}` },
                ':focus-within': { outline: `3px solid ${CHOSEN}`, outlineOffset: '4px' },
              })}
            >
              <input
                type="radio"
                name={props.name}
                value={id}
                checked={isOn}
                aria-label={label}
                aria-describedby={`${props.name}-${id}`}
                onChange={() => props.onPick(id)}
                className={css({ position: 'absolute', opacity: 0 })}
              />
              {picture}
              <span className={css({ display: 'block', padding: '12px 14px 14px' })}>
                <span className={css({ ...theme.typography.LabelMedium, fontWeight: 700 })}>
                  {label}
                </span>
                <span
                  id={`${props.name}-${id}`}
                  className={css({
                    display: 'block',
                    marginTop: '2px',
                    fontSize: '14px',
                    lineHeight: '20px',
                    color: '#3D5C65',
                  })}
                >
                  {answers}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Photo({ src }: { src: string }) {
  const [css] = useStyletron();
  return (
    <img
      src={src}
      alt=""
      width="480"
      height="270"
      className={css({ display: 'block', width: '100%', height: 'auto' })}
    />
  );
}

import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../theme/nexus-theme';

/** Rounded buttons in a row, of which one is chosen, or none. */
export function Pills<T extends string>(props: {
  label: string;
  options: { id: T; label: string }[];
  value: T | undefined;
  isDisabled?: boolean;
  onChange: (value: T) => void;
}) {
  const [css] = useStyletron();
  return (
    <div
      role="group"
      aria-label={props.label}
      className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}
    >
      {props.options.map(({ id, label }) => {
        const isOn = id === props.value;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={isOn}
            disabled={props.isDisabled}
            onClick={() => props.onChange(id)}
            className={css({
              minHeight: '44px',
              padding: '0 18px',
              border: 0,
              borderRadius: '999px',
              fontFamily: 'inherit',
              fontSize: '15px',
              fontWeight: 600,
              cursor: props.isDisabled ? 'default' : 'pointer',
              color: isOn ? '#FFFFFF' : NEXUS_PALETTE.teal800,
              backgroundColor: isOn ? NEXUS_PALETTE.teal800 : '#FFFFFF',
              opacity: props.isDisabled && !isOn ? 0.6 : 1,
              boxShadow: `inset 0 0 0 1px ${isOn ? NEXUS_PALETTE.teal800 : '#BCD3DA'}`,
              ':focus-visible': {
                outline: `3px solid ${NEXUS_PALETTE.teal500}`,
                outlineOffset: '2px',
              },
            })}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

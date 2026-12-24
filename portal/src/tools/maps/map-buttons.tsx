import { useStyletron } from 'baseui';

import type { ReactNode } from 'react';

const FOCUS_RING = { outline: '3px solid #0B5CAD', outlineOffset: '2px' };

/** A row or a column of buttons on the map, of which one is on. */
export function MapButtons<T extends string>(props: {
  label: string;
  options: { id: T; label: string; icon?: ReactNode; isDisabled?: boolean }[];
  value: T;
  onPick: (id: T) => void;
  isColumn?: boolean;
  isDark?: boolean;
}) {
  const [css] = useStyletron();
  const { isDark } = props;
  return (
    <div
      role="group"
      aria-label={props.label}
      className={css({
        display: 'flex',
        flexDirection: props.isColumn ? 'column' : 'row',
        flexWrap: props.isColumn ? 'nowrap' : 'wrap',
        gap: '2px',
        padding: '4px',
        borderRadius: '14px',
        backgroundColor: isDark ? '#123640' : '#E3ECEE',
        '@media (max-width: 860px)': { flexDirection: 'row' },
      })}
    >
      {props.options.map((option) => {
        const isOn = option.id === props.value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={isOn}
            disabled={option.isDisabled}
            onClick={() => props.onPick(option.id)}
            className={css({
              display: 'inline-flex',
              flex: '1 0 auto',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              minHeight: '38px',
              padding: '0 14px',
              borderWidth: 0,
              borderRadius: '10px',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: '14px',
              fontWeight: 600,
              color: isDark ? (isOn ? '#0B2A33' : '#D5E6EA') : '#0B2A33',
              backgroundColor: isOn ? (isDark ? '#D3EDF1' : '#ffffff') : 'transparent',
              boxShadow: isOn ? '0 1px 4px rgba(0, 55, 70, .25)' : 'none',
              ':disabled': { opacity: 0.45, cursor: 'not-allowed' },
              ':focus-visible': FOCUS_RING,
            })}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

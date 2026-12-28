import { useStyletron } from 'baseui';

import type { ReactNode } from 'react';

/** One line over the code, with what the person can do about it. */
export function Notice(props: { children: ReactNode; action?: ReactNode; isWarning?: boolean }) {
  const [css] = useStyletron();
  return (
    <div
      role="status"
      className={css({
        display: 'flex',
        flex: 'none',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '4px 12px',
        padding: '6px 16px',
        backgroundColor: props.isWarning ? '#FDF3DC' : '#E2F1F6',
      })}
    >
      {props.children}
      {props.action}
    </div>
  );
}

/** A button inside a sentence. */
export function PlainButton(props: { children: ReactNode; onPress: () => void }) {
  const [css] = useStyletron();
  return (
    <button
      type="button"
      onClick={props.onPress}
      className={css({
        padding: 0,
        border: 0,
        font: 'inherit',
        color: 'inherit',
        backgroundColor: 'transparent',
        textDecoration: 'underline',
        cursor: 'pointer',
      })}
    >
      {props.children}
    </button>
  );
}

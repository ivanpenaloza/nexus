import { useStyletron } from 'baseui';

import { INK } from '../parts';
import { focusRing } from './styles';

import type { ReactNode } from 'react';

/** A title that opens and closes what is under it. */
export function Disclosure(props: { isOpen: boolean; onToggle: () => void; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <button
      type="button"
      aria-expanded={props.isOpen}
      onClick={props.onToggle}
      className={css({
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        minHeight: '28px',
        padding: 0,
        border: 0,
        backgroundColor: 'transparent',
        color: INK.strong,
        fontFamily: 'inherit',
        fontSize: '15px',
        fontWeight: 700,
        textAlign: 'left',
        cursor: 'pointer',
        ':hover': { color: '#00707F' },
        ':focus-visible': focusRing,
      })}
    >
      <svg
        aria-hidden
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        stroke="#00707F"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={css({ transform: props.isOpen ? 'rotate(90deg)' : 'none' })}
      >
        <path d="M4 2l4 4-4 4" />
      </svg>
      {props.children}
    </button>
  );
}

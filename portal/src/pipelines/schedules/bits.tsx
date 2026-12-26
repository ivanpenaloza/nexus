import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { INK } from '../parts';

import type { ReactNode } from 'react';

export const PHONE = '@media (max-width: 760px)';
const FOCUS = { outline: `3px solid ${NEXUS_PALETTE.teal500}`, outlineOffset: '2px' };

export function CardTitle({ children, isLive }: { children: ReactNode; isLive?: boolean }) {
  const [css] = useStyletron();
  return (
    <h2
      aria-live={isLive ? 'polite' : undefined}
      className={css({
        margin: 0,
        fontSize: '18px',
        lineHeight: '26px',
        fontWeight: 700,
        color: INK.strong,
      })}
    >
      {children}
    </h2>
  );
}

export function ArrowButton(props: {
  label: string;
  to: 'before' | 'after';
  disabled?: boolean;
  onClick: () => void;
}) {
  const [css] = useStyletron();
  return (
    <button
      type="button"
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className={css({
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '36px',
        height: '36px',
        padding: 0,
        border: 0,
        borderRadius: '18px',
        backgroundColor: 'transparent',
        color: NEXUS_PALETTE.teal600,
        cursor: 'pointer',
        ':hover': { backgroundColor: NEXUS_PALETTE.teal50 },
        ':disabled': { color: '#A9BEC5', cursor: 'not-allowed', backgroundColor: 'transparent' },
        ':focus-visible': FOCUS,
      })}
    >
      <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden>
        <path
          d={props.to === 'before' ? 'M12 4l-6 6 6 6' : 'M8 4l6 6-6 6'}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

const PLAIN = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: '36px',
  padding: 0,
  border: 0,
  backgroundColor: 'transparent',
  fontFamily: 'inherit',
  fontSize: '14px',
  lineHeight: '20px',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  textDecoration: 'none',
  justifySelf: 'start',
} as const;

/** A quiet action in a row. */
export function PlainButton(props: { label?: string; onClick: () => void; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <button
      type="button"
      aria-label={props.label}
      onClick={props.onClick}
      className={css({
        ...PLAIN,
        color: NEXUS_PALETTE.teal600,
        cursor: 'pointer',
        ':hover': { textDecoration: 'underline' },
        ':focus-visible': FOCUS,
      })}
    >
      {props.children}
    </button>
  );
}

/** Goes to the screen where the action is done. `why` turns it off and says the reason. */
export function ActionLink(props: {
  to: string;
  label?: string;
  why?: string;
  isPill?: boolean;
  children: ReactNode;
}) {
  const [css] = useStyletron();
  const look = props.isPill
    ? { ...PLAIN, minHeight: '40px', padding: '0 16px', borderRadius: '999px' }
    : PLAIN;
  if (props.why)
    return (
      <span
        role="link"
        aria-disabled="true"
        aria-label={props.label}
        title={props.why}
        className={css({
          ...look,
          color: '#6E858D',
          cursor: 'not-allowed',
          boxShadow: props.isPill ? 'inset 0 0 0 1px #DAE9EE' : 'none',
        })}
      >
        {props.children}
      </span>
    );
  return (
    <Link
      to={props.to}
      aria-label={props.label}
      className={css({
        ...look,
        color: props.isPill ? INK.strong : NEXUS_PALETTE.teal600,
        boxShadow: props.isPill ? 'inset 0 0 0 1px #A9C4CC' : 'none',
        ':hover': props.isPill
          ? { backgroundColor: NEXUS_PALETTE.teal50 }
          : { textDecoration: 'underline' },
        ':focus-visible': FOCUS,
      })}
    >
      {props.children}
    </Link>
  );
}

/** A name that opens the thing it names. */
export function NameLink({ to, children }: { to: string; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <Link
      to={to}
      className={css({
        color: NEXUS_PALETTE.teal600,
        fontSize: '15px',
        lineHeight: '20px',
        fontWeight: 600,
        textDecoration: 'none',
        ':hover': { textDecoration: 'underline' },
        ':focus-visible': FOCUS,
      })}
    >
      {children}
    </Link>
  );
}

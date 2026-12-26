import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { INK } from '../parts';

import type { ReactNode } from 'react';

/** From here on the two halves of the screen stand side by side. */
export const WIDE = '@media screen and (min-width: 1320px)';
export const FOCUS = { outline: `3px solid ${NEXUS_PALETTE.teal500}` };
export const PADDING = 20;

/** A choice inside the panel that looks like a link, because it changes what is shown. */
export function PlainButton(props: { onClick: () => void; children: ReactNode; label?: string }) {
  const [css] = useStyletron();
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-label={props.label}
      className={css({
        border: 0,
        padding: '2px 0',
        margin: '-2px 0',
        backgroundColor: 'transparent',
        textAlign: 'left',
        fontFamily: 'inherit',
        fontSize: '14px',
        lineHeight: '20px',
        fontWeight: 600,
        color: NEXUS_PALETTE.teal600,
        cursor: 'pointer',
        ':hover': { color: NEXUS_PALETTE.teal800, textDecoration: 'underline' },
        ':focus-visible': FOCUS,
      })}
    >
      {props.children}
    </button>
  );
}

type Look = { isMain?: boolean; isSmall?: boolean };

function useButtonLook() {
  const [css] = useStyletron();
  return ({ isMain, isSmall, isOff }: Look & { isOff?: boolean }) =>
    css({
      display: 'inline-flex',
      alignItems: 'center',
      minHeight: isSmall ? '34px' : '42px',
      padding: isSmall ? '0 14px' : '0 20px',
      border: 0,
      borderRadius: '999px',
      fontFamily: 'inherit',
      fontSize: isSmall ? '14px' : '15px',
      fontWeight: 600,
      whiteSpace: 'nowrap',
      textDecoration: 'none',
      color: isOff ? INK.faint : isMain ? '#FFFFFF' : NEXUS_PALETTE.teal800,
      backgroundColor: isOff ? '#EDF2F4' : isMain ? NEXUS_PALETTE.teal800 : '#FFFFFF',
      boxShadow: isMain || isOff ? 'none' : 'inset 0 0 0 1px #A9C6CE',
      cursor: isOff ? 'not-allowed' : 'pointer',
      ':hover': isOff
        ? {}
        : { backgroundColor: isMain ? NEXUS_PALETTE.teal700 : NEXUS_PALETTE.teal50 },
      ':focus-visible': { ...FOCUS, outlineOffset: '2px' },
    });
}

export function ActionButton(
  props: Look & { onClick: () => void; children: ReactNode; isBusy?: boolean }
) {
  const look = useButtonLook();
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.isBusy}
      className={look({ ...props, isOff: props.isBusy })}
    >
      {props.children}
    </button>
  );
}

/** A link that looks like a button. With `why` it cannot be used, and says the reason. */
export function ActionLink(props: Look & { to: string; children: ReactNode; why?: string }) {
  const look = useButtonLook();
  if (props.why) {
    return (
      <span
        role="link"
        aria-disabled="true"
        tabIndex={0}
        title={props.why}
        className={look({ ...props, isOff: true })}
      >
        {props.children}
      </span>
    );
  }
  return (
    <Link to={props.to} className={look(props)}>
      {props.children}
    </Link>
  );
}

/** Small round choices, one of them on. */
export function Chips<T extends string>(props: {
  label: string;
  options: { id: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const [css] = useStyletron();
  return (
    <div
      role="group"
      aria-label={props.label}
      className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}
    >
      {props.options.map((option) => {
        const isOn = option.id === props.value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={isOn}
            onClick={() => props.onChange(option.id)}
            className={css({
              border: 0,
              minHeight: '32px',
              padding: '0 13px',
              borderRadius: '999px',
              fontFamily: 'inherit',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
              color: isOn ? '#FFFFFF' : INK.soft,
              backgroundColor: isOn ? NEXUS_PALETTE.teal800 : '#EDF2F4',
              ':focus-visible': { ...FOCUS, outlineOffset: '2px' },
            })}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** A short list to choose from. */
export function Picker(props: {
  label: string;
  /** Shows the label above instead of only naming the list. */
  isLabelled?: boolean;
  value: string;
  options: { id: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const [css] = useStyletron();
  const list = (
    <select
      aria-label={props.isLabelled ? undefined : props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
      className={css({
        minHeight: '36px',
        maxWidth: '100%',
        border: '1px solid #6E94A0',
        borderRadius: '10px',
        backgroundColor: '#FFFFFF',
        fontFamily: 'inherit',
        fontSize: '14px',
        fontWeight: 600,
        color: INK.strong,
        padding: '0 8px',
        ':focus-visible': FOCUS,
      })}
    >
      {props.options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
  if (!props.isLabelled) return list;
  return (
    <label
      className={css({
        display: 'grid',
        gap: '4px',
        fontSize: '13px',
        fontWeight: 600,
        color: INK.soft,
      })}
    >
      {props.label}
      {list}
    </label>
  );
}

/** The sentence that opens a tab. */
export function Lead({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <p
      className={css({
        margin: 0,
        padding: `14px ${PADDING}px 12px`,
        fontSize: '15px',
        lineHeight: '23px',
        fontWeight: 500,
        color: INK.strong,
        overflowWrap: 'anywhere',
      })}
    >
      {children}
    </p>
  );
}

export function SmallTitle({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <h3
      className={css({
        margin: 0,
        padding: `14px ${PADDING}px 6px`,
        fontSize: '14px',
        lineHeight: '20px',
        color: INK.strong,
      })}
    >
      {children}
    </h3>
  );
}

/** Quiet words under a table or a drawing. */
export function Note({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <p
      className={css({
        margin: 0,
        padding: `10px ${PADDING}px 14px`,
        fontSize: '13px',
        lineHeight: '18px',
        color: INK.soft,
      })}
    >
      {children}
    </p>
  );
}

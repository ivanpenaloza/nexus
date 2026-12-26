import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { INK, LINE } from '../parts';

import type { CSSProperties, ReactNode } from 'react';
import type { StyleObject } from 'styletron-react';

/** Below this width the page is one column. */
export const NARROW = '@media (max-width: 760px)';

/** An input, a select or a text area. */
export const INPUT: StyleObject = {
  boxSizing: 'border-box',
  minHeight: '44px',
  maxWidth: '100%',
  minWidth: 0,
  padding: '0 14px',
  border: '1px solid #7B97A0',
  borderRadius: '12px',
  backgroundColor: '#FFFFFF',
  color: INK.strong,
  fontFamily: 'inherit',
  fontSize: '15px',
  ':disabled': { backgroundColor: '#F1F6F8', color: INK.soft },
  ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}`, outlineOffset: '1px' },
};

/** A check box or a radio button. */
export const CHECK: CSSProperties = {
  flexShrink: 0,
  width: 18,
  height: 18,
  margin: '1px 0 0',
  accentColor: NEXUS_PALETTE.teal600,
};

/** A white button with an outline, for actions beside the main one. */
export const OUTLINED = {
  BaseButton: {
    style: {
      backgroundColor: '#FFFFFF',
      boxShadow: 'inset 0 0 0 1px #A9C6CE',
      ':hover': { backgroundColor: NEXUS_PALETTE.teal50, boxShadow: 'inset 0 0 0 1px #A9C6CE' },
    },
  },
};

export function PlainButton(props: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      kind="secondary"
      size="compact"
      overrides={OUTLINED}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </Button>
  );
}

/** A small action inside a row or a sentence. */
export function TextButton(props: { children: ReactNode; label?: string; onClick: () => void }) {
  const [css] = useStyletron();
  return (
    <button
      type="button"
      aria-label={props.label}
      onClick={props.onClick}
      className={css({
        border: 0,
        minHeight: '32px',
        padding: '4px 8px',
        borderRadius: '999px',
        backgroundColor: 'transparent',
        color: NEXUS_PALETTE.teal600,
        fontFamily: 'inherit',
        fontSize: '14px',
        fontWeight: 600,
        textAlign: 'left',
        whiteSpace: 'nowrap',
        cursor: 'pointer',
        ':hover': { backgroundColor: NEXUS_PALETTE.teal50, color: NEXUS_PALETTE.teal800 },
        ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}` },
      })}
    >
      {props.children}
    </button>
  );
}

/** A name above a control. */
export function Labelled(props: { label: ReactNode; children: ReactNode; style?: CSSProperties }) {
  return (
    <label style={{ display: 'block', minWidth: 0, ...props.style }}>
      <span style={{ display: 'block', paddingBottom: 5, fontSize: 14, fontWeight: 600 }}>
        {props.label}
      </span>
      {props.children}
    </label>
  );
}

const NOTE_COLORS = {
  info: { backgroundColor: '#E6F0FA', color: INK.strong },
  quiet: { backgroundColor: '#EDF2F4', color: INK.strong },
  warning: { backgroundColor: '#FDF3DC', color: '#6B4700' },
};

/** A coloured box with a sentence that matters now. */
export function Note(props: { tone: keyof typeof NOTE_COLORS; children: ReactNode }) {
  return (
    <div
      role="status"
      style={{
        padding: '11px 14px',
        borderRadius: 12,
        fontSize: 15,
        lineHeight: '22px',
        ...NOTE_COLORS[props.tone],
      }}
    >
      {props.children}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <span
      id={id}
      role="alert"
      style={{ display: 'block', paddingTop: 4, fontSize: 13, fontWeight: 600, color: '#8A0031' }}
    >
      {children}
    </span>
  );
}

/** A plain table inside a card. Give it a `minWidth` to let it scroll on a narrow screen. */
export function Table(props: {
  caption: string;
  head: { label: ReactNode; align?: 'right'; isExtra?: boolean }[];
  children: ReactNode;
  minWidth?: string;
  /** Space at both sides, when the table touches the edges of its card. */
  inset?: string;
}) {
  const [css] = useStyletron();
  const inset = props.inset ?? '0px';
  return (
    <div className={css({ overflowX: 'auto' })}>
      <table
        className={css({
          width: '100%',
          minWidth: props.minWidth,
          borderCollapse: 'collapse',
          fontSize: '14px',
          lineHeight: '20px',
          fontVariantNumeric: 'tabular-nums',
        })}
      >
        <caption className={css({ position: 'absolute', left: '-10000px' })}>
          {props.caption}
        </caption>
        <thead>
          <tr>
            {props.head.map((column, i) => (
              <th
                key={i}
                scope="col"
                className={css({
                  ...cellStyle(inset, i === 0, i === props.head.length - 1),
                  textAlign: column.align ?? 'left',
                  fontWeight: 600,
                  color: INK.soft,
                  borderTopWidth: 0,
                  ...(column.isExtra ? { [NARROW]: { display: 'none' } } : {}),
                })}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{props.children}</tbody>
      </table>
    </div>
  );
}

const cellStyle = (inset: string, isFirst?: boolean, isLast?: boolean): StyleObject => ({
  paddingTop: '12px',
  paddingBottom: '12px',
  paddingLeft: isFirst ? inset : '8px',
  paddingRight: isLast ? inset : '8px',
  borderTopWidth: '1px',
  borderTopStyle: 'solid',
  borderTopColor: LINE,
  textAlign: 'left',
  verticalAlign: 'top',
});

export function Cell(props: {
  children?: ReactNode;
  isHead?: boolean;
  align?: 'right';
  inset?: string;
  isFirst?: boolean;
  isLast?: boolean;
  /** Hidden on a narrow screen. */
  isExtra?: boolean;
}) {
  const [css] = useStyletron();
  const Tag = props.isHead ? 'th' : 'td';
  return (
    <Tag
      scope={props.isHead ? 'row' : undefined}
      className={css({
        ...cellStyle(props.inset ?? '0px', props.isFirst ?? props.isHead, props.isLast),
        ...(props.align ? { textAlign: props.align } : {}),
        ...(props.isExtra ? { [NARROW]: { display: 'none' } } : {}),
        fontWeight: props.isHead ? 600 : 400,
      })}
    >
      {props.children}
    </Tag>
  );
}

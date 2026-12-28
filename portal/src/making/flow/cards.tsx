import { useStyletron } from 'baseui';

import { Mark, MarkedWord } from '../../pipelines/marks';
import { CHECK } from '../../pipelines/control/ui';
import { INK, LINE, MONO } from '../../pipelines/parts';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';

import type { ReactNode } from 'react';
import type { Place } from './places';
import type { StageState } from './words';

const EDGE = '#BCD3DA';
export const LIT = '#0B5CAD';

export type Seen = { isSeen: boolean; onLook: () => void };

/** One of the four parts of the process, behind its cards. */
export function Zone({ name, place }: { name: string; place: Place }) {
  return (
    <div
      style={{
        ...{ position: 'absolute', boxSizing: 'border-box', padding: '8px 14px' },
        ...place,
        borderRadius: 16,
        backgroundColor: '#EAF2F5',
        fontSize: 14,
        lineHeight: '20px',
        fontWeight: 700,
        color: NEXUS_PALETTE.teal800,
      }}
    >
      {name}
    </div>
  );
}

export function ColumnTitle(props: { title: string; left: number; state: StageState }) {
  return (
    <div style={{ position: 'absolute', left: props.left, top: 36, whiteSpace: 'nowrap' }}>
      <h2 style={{ margin: 0, fontSize: 16, lineHeight: '22px' }}>{props.title}</h2>
      <span style={{ fontSize: 14, lineHeight: '24px' }}>
        <MarkedWord name={props.state.mark} word={props.state.word} />
      </span>
    </div>
  );
}

const surface = (place: Place, { isSeen, isOff }: { isSeen: boolean; isOff?: boolean }) =>
  ({
    position: 'absolute',
    ...place,
    boxSizing: 'border-box',
    borderRadius: 10,
    backgroundColor: isOff ? '#F3F7F8' : '#FFFFFF',
    boxShadow: isSeen ? `inset 0 0 0 2px ${LIT}` : `inset 0 0 0 1px ${isOff ? '#D3DFE3' : EDGE}`,
  }) as const;

const PLAIN = {
  boxSizing: 'border-box',
  minWidth: 0,
  border: 0,
  backgroundColor: 'transparent',
  fontFamily: 'inherit',
  color: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
  ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}`, outlineOffset: '-1px' },
} as const;

/** A source or a feature: the box takes it in or out, and the name says what it is. */
export function Tickable(
  props: Seen & {
    place: Place;
    name: string;
    small?: string;
    isCode?: boolean;
    isOn: boolean;
    /** Only one of its kind can be chosen. */
    oneOf?: string;
    /** Why it cannot be changed; the name can still be pressed. */
    isLocked: boolean;
    onToggle: () => void;
  }
) {
  const [css] = useStyletron();
  const { name, small, isOn, isLocked, oneOf } = props;
  const cut = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
  return (
    <div style={{ ...surface(props.place, { ...props, isOff: !isOn }), display: 'flex' }}>
      <label
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          width: '44px',
          cursor: isLocked ? 'default' : 'pointer',
        })}
      >
        <input
          type={oneOf ? 'radio' : 'checkbox'}
          name={oneOf}
          aria-label={`Use ${name}`}
          checked={isOn}
          disabled={isLocked}
          onChange={props.onToggle}
          style={{ ...CHECK, margin: 0, accentColor: NEXUS_PALETTE.teal800 }}
        />
      </label>
      <button
        type="button"
        aria-pressed={props.isSeen}
        onClick={props.onLook}
        title={name}
        className={css({
          ...PLAIN,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          flexGrow: 1,
          padding: '0 10px 0 0',
          borderRadius: '0 10px 10px 0',
          color: isOn ? INK.strong : INK.faint,
        })}
      >
        <span
          className={css({
            ...cut,
            maxWidth: '100%',
            fontFamily: props.isCode ? MONO : 'inherit',
            fontSize: props.isCode ? '13px' : '15px',
            lineHeight: '20px',
            fontWeight: 600,
          })}
        >
          {name}
        </span>
        {small && (
          <span
            className={css({
              ...cut,
              maxWidth: '100%',
              fontSize: '13px',
              lineHeight: '17px',
              color: INK.faint,
            })}
          >
            {small}
          </span>
        )}
      </button>
    </div>
  );
}

export function CleanCard(props: {
  place: Place;
  title: ReactNode;
  small: string;
  isOff: boolean;
  /** Its newest file did not get here: the version is the one from before. */
  stopped?: string;
}) {
  return (
    <div
      style={{
        ...surface(props.place, { isSeen: false, isOff: props.isOff }),
        padding: '5px 12px',
        fontSize: 15,
        lineHeight: '19px',
        whiteSpace: 'nowrap',
      }}
    >
      <b style={{ fontWeight: 600 }}>{props.title}</b>
      <br />
      {props.stopped ? (
        <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13 }}>
          <Mark name="failed" size={13} />
          <span style={{ color: '#8A0031', fontWeight: 600 }}>{props.stopped}</span>
        </span>
      ) : (
        <span style={{ fontSize: 13, color: INK.soft }}>{props.small}</span>
      )}
    </div>
  );
}

/** A white card that can be pressed: the store, and the three parts of the training set. */
export function BigCard(props: Seen & { place: Place; label: string; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-pressed={props.isSeen}
      onClick={props.onLook}
      style={surface(props.place, props)}
      className={css({
        ...PLAIN,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'flex-start',
        gap: '4px',
        padding: '8px 18px',
        fontSize: '14px',
        lineHeight: '19px',
        color: INK.soft,
      })}
    >
      {props.children}
    </button>
  );
}

export function SplitBox({ place, children }: { place: Place; children: ReactNode }) {
  return (
    <div
      style={{
        ...surface(place, { isSeen: false }),
        boxShadow: `inset 0 0 0 1px ${LINE}`,
        display: 'grid',
        gap: 8,
        alignContent: 'center',
        padding: '10px 18px',
      }}
    >
      {children}
    </div>
  );
}

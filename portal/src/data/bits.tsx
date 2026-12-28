import { useStyletron } from 'baseui';

import { MarkedWord } from '../pipelines/marks';
import { INK, LINE } from '../pipelines/parts';
import { LEVELS, stateOf } from './words';

import type { ReactNode } from 'react';
import type { Level, Table } from './types';

/** From here on there is no room for three levels side by side. */
export const NARROW = '@media (max-width: 900px)';

/** The name of a level, always with the same colour. */
export function LevelTag({ level }: { level: Level }) {
  const [css] = useStyletron();
  const { name, ink, surface } = LEVELS[level];
  return (
    <span
      className={css({
        display: 'inline-block',
        padding: '2px 10px',
        borderRadius: '999px',
        backgroundColor: surface,
        color: ink,
        fontSize: '13px',
        lineHeight: '20px',
        fontWeight: 700,
        whiteSpace: 'nowrap',
      })}
    >
      {name}
    </span>
  );
}

export function StateMark({ table }: { table: Pick<Table, 'kind' | 'state'> }) {
  const { word, mark } = stateOf(table);
  return <MarkedWord name={mark} word={word} />;
}

/** Quiet text under or beside the main one. */
export function Quiet({ children }: { children: ReactNode }) {
  return <span style={{ color: INK.soft }}>{children}</span>;
}

/** A share of something, as a line that fills up. Say the number beside it. */
export function ShareBar({ share, color }: { share: number; color: string }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'block',
        height: 8,
        borderRadius: 4,
        overflow: 'hidden',
        backgroundColor: LINE,
      }}
    >
      <span
        style={{
          display: 'block',
          height: '100%',
          minWidth: share > 0 ? 2 : 0,
          width: `${Math.min(100, share * 100)}%`,
          backgroundColor: color,
        }}
      />
    </span>
  );
}

export type Bar = { name: string; share: number; value: string };

/** Things compared by the length of a line, the longest one first. */
export function Bars(props: { label: string; bars: Bar[]; color: string }) {
  const [css] = useStyletron();
  return (
    <ul
      aria-label={props.label}
      className={css({
        display: 'grid',
        alignContent: 'start',
        gap: '12px',
        margin: 0,
        padding: 0,
        listStyle: 'none',
      })}
    >
      {props.bars.map((bar) => (
        <li key={bar.name} className={css({ fontSize: '14px', lineHeight: '20px' })}>
          <span
            className={css({
              display: 'flex',
              justifyContent: 'space-between',
              gap: '16px',
              paddingBottom: '4px',
            })}
          >
            <span className={css({ overflowWrap: 'anywhere' })}>{bar.name}</span>
            <strong className={css({ flexShrink: 0, fontVariantNumeric: 'tabular-nums' })}>
              {bar.value}
            </strong>
          </span>
          <ShareBar share={bar.share} color={props.color} />
        </li>
      ))}
    </ul>
  );
}

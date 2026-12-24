import { useStyletron } from 'baseui';

import type { ReactNode } from 'react';

/** Grey stripes: the sign of a state with too few cases for a KPI. */
export const HATCH_ID = 'country-map-hatch';
export const HATCH_CSS = 'repeating-linear-gradient(135deg, #93A8AF 0 1.6px, #F4F6F7 1.6px 5px)';
export const ABSENT_COLOR = '#FFFFFF';
export const CHOSEN_COLOR = '#0B5CAD';
export const CHOSEN_FILL = '#E6F0FA';
export const HOVER_FILL = '#D3E9EC';
export const LIMIT_COLOR = '#C2486E';
export const COUNTRY_COLOR = '#6E858D';
export const LINE_COLORS = ['#00707F', '#B25E00'];

const KINDS = {
  warning: {
    shape: 'M8 1.6L15 14H1Z',
    sign: 'M8 6v3.6M8 12v.1',
    fill: '#C48500',
    ink: '#6B4700',
    background: '#FDF3DC',
  },
  good: {
    shape: 'M8 1a7 7 0 1 0 0 14A7 7 0 1 0 8 1Z',
    sign: 'M5 8.2l2.2 2.2L11.2 6',
    fill: '#1B8A5A',
    ink: '#0F5C3B',
    background: '#E6F4ED',
  },
  few: {
    shape: 'M8 1a7 7 0 1 0 0 14A7 7 0 1 0 8 1Z',
    sign: 'M5 8h6',
    fill: '#6E858D',
    ink: '#3D5C65',
    background: '#EDF2F4',
  },
};
type Kind = keyof typeof KINDS;

export function Mark({ kind }: { kind: Kind }) {
  const { shape, sign, fill } = KINDS[kind];
  return (
    <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" style={{ flex: 'none' }}>
      <path d={shape} fill={fill} stroke={fill} strokeWidth="1" strokeLinejoin="round" />
      <path
        d={sign}
        fill="none"
        stroke="#ffffff"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A status as shape, word and colour; `plain` leaves out the coloured background. */
export function Status(props: { kind: Kind; plain?: boolean; children: ReactNode }) {
  const [css] = useStyletron();
  const { ink, background } = KINDS[props.kind];
  return (
    <span
      className={css({
        display: 'inline-flex',
        alignItems: 'center',
        gap: props.plain ? '4px' : '6px',
        padding: props.plain ? '0' : '4px 10px 4px 8px',
        borderRadius: '999px',
        fontSize: '13px',
        lineHeight: '18px',
        fontWeight: 700,
        whiteSpace: 'nowrap',
        color: ink,
        backgroundColor: props.plain ? 'transparent' : background,
      })}
    >
      <Mark kind={props.kind} />
      {props.children}
    </span>
  );
}

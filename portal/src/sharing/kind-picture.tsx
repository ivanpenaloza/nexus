import { SERIES } from '../theme/chart-colors';
import { NEXUS_PALETTE } from '../theme/nexus-theme';

import type { ReactNode } from 'react';
import type { ShareKind } from '../api/types';

const { teal800, teal600 } = NEXUS_PALETTE;
const SOFT = '#5EA3AE';

const DRAWINGS: Record<ShareKind, ReactNode> = {
  project: <path d="M6 14H34L40 20H86V50H6Z" fill={teal600} />,
  model: (
    <>
      <circle cx="16" cy="28" r="8" fill={teal800} />
      <circle cx="46" cy="28" r="8" fill={teal600} />
      <circle cx="76" cy="28" r="8" fill={SOFT} />
      <path d="M24 28H38M54 28H68" stroke="#7FA3AE" strokeWidth="3" />
    </>
  ),
  evaluation: (
    <>
      <path d="M4 52C10 20 30 8 88 4" stroke={SERIES[0]} strokeWidth="4" />
      <path d="M4 52L88 4" stroke="#8A9BA1" strokeWidth="2" strokeDasharray="4 4" />
    </>
  ),
  comparison: (
    <>
      <path d="M4 12H72M4 36H50" stroke={SERIES[0]} strokeWidth="8" />
      <path d="M4 23H86M4 47H62" stroke={SERIES[1]} strokeWidth="8" />
    </>
  ),
  map: (
    <>
      <path d="M4 6L30 10L46 24L58 22L64 38L78 40L88 32L84 48L62 52L40 42L26 26Z" fill={teal600} />
      <path d="M4 6L18 8L26 26L16 22Z" fill={SOFT} />
    </>
  ),
};

/** A small drawing that says what kind of thing was shared. */
export function KindPicture({ kind }: { kind: ShareKind }) {
  return (
    <svg aria-hidden width="68" height="40" viewBox="0 0 92 56" fill="none">
      {DRAWINGS[kind]}
    </svg>
  );
}

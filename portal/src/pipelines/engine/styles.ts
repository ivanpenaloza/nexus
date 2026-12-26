import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { INK, LINE } from '../parts';

import type { StyleObject } from 'styletron-react';

export const WIDE = '@media (min-width: 900px)';
export const NARROW = '@media (max-width: 899px)';

export const RED_DASHES = 'repeating-linear-gradient(90deg, #A3003A 0 5px, #FFFFFF 5px 9px)';
export const EXPECTED = 'repeating-linear-gradient(135deg, #BFD6EE 0 4px, #EAF2FA 4px 8px)';
export const UNKNOWN = 'repeating-linear-gradient(135deg, #C3D1D6 0 4px, #EDF2F4 4px 8px)';

export const focusRing: StyleObject = {
  outline: `3px solid ${NEXUS_PALETTE.teal500}`,
  outlineOffset: '2px',
};
export const CAPTION: StyleObject = { fontSize: '13px', lineHeight: '18px', color: INK.soft };
export const TITLE: StyleObject = {
  margin: 0,
  fontSize: '18px',
  lineHeight: '24px',
  fontWeight: 700,
};
export const LINK: StyleObject = {
  color: NEXUS_PALETTE.teal600,
  fontWeight: 600,
  textDecoration: 'underline',
  textUnderlineOffset: '3px',
  borderRadius: '4px',
  ':hover': { color: NEXUS_PALETTE.teal800 },
  ':focus-visible': focusRing,
};
/** A row of the drawing: what it is, the time, and how it stands now. */
export const ROW: StyleObject = {
  display: 'grid',
  borderTop: `1px solid ${LINE}`,
  [WIDE]: { gridTemplateColumns: '224px minmax(0, 1fr) 292px' },
  [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr)' },
};
/** The same, but on a narrow screen the words on both sides stand together over the drawing. */
export const PAIRED_ROW: StyleObject = {
  ...ROW,
  [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' },
};
export const PAIRED_CHART: StyleObject = { [NARROW]: { gridColumn: '1 / -1', order: 1 } };
export const LEFT: StyleObject = { padding: '12px 12px 12px 20px', minWidth: 0 };
export const CHART: StyleObject = {
  position: 'relative',
  minWidth: 0,
  overflow: 'hidden',
  [WIDE]: { borderLeft: `1px solid ${LINE}`, borderRight: `1px solid ${LINE}` },
};
export const RIGHT: StyleObject = {
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  gap: '2px',
  minWidth: 0,
  padding: '10px 20px 10px 16px',
  fontSize: '14px',
  lineHeight: '19px',
  [NARROW]: { padding: '10px 16px 10px 8px' },
};

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { INK } from '../parts';

import type { StyleObject } from 'styletron-react';

// The ranges do not overlap, so the order in which Styletron writes them never matters.
export const WIDE = '@media (min-width: 1360px)';
export const MIDDLE = '@media (min-width: 900px) and (max-width: 1359px)';
export const NARROW = '@media (max-width: 899px)';

export const focusRing: StyleObject = {
  outline: `3px solid ${NEXUS_PALETTE.teal500}`,
  outlineOffset: '2px',
};

/** The three lines of each part of a card: what it is, the value, and more about it. */
export const LABEL: StyleObject = {
  display: 'block',
  fontSize: '13px',
  lineHeight: '19px',
  color: INK.faint,
};
export const VALUE: StyleObject = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: '7px',
  fontSize: '15px',
  lineHeight: '23px',
  fontWeight: 600,
};
export const DETAIL: StyleObject = {
  display: 'block',
  fontSize: '13px',
  lineHeight: '19px',
  color: INK.soft,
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

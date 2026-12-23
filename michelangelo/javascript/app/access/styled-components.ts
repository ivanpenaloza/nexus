import { styled } from 'baseui';

import { BANAMEX_FONT_FAMILY, BANAMEX_PALETTE } from '../theme/banamex-theme';

import type { AccessTileStyleProps } from './types';

const P = BANAMEX_PALETTE;
const MUTED_ON_LIGHT = '#34555E';
const MUTED_ON_TEAL = '#A0D6E2';
const EASE_IN_OUT = 'cubic-bezier(.77, 0, .18, 1)';
const EASE_OUT = 'cubic-bezier(.16, 1, .3, 1)';
const NARROW = '@media (max-width: 820px)';
const REDUCED_MOTION = '@media (prefers-reduced-motion: reduce)';
const STILL = {
  animationDuration: '.01ms',
  animationIterationCount: 1,
  transitionDuration: '.01ms',
};

const TILE_TONES = {
  white: { background: P.white, color: P.teal800 },
  teal: { background: P.teal800, color: P.white },
  mint: { background: P.teal200, color: P.teal800 },
  red: { background: P.redDark, color: P.white },
  note: { background: P.teal100, color: P.teal800 },
};

export const StyledAccessStage = styled('main', {
  display: 'grid',
  minHeight: '100vh',
  overflow: 'hidden',
  background: P.teal50,
  color: P.teal800,
  fontFamily: BANAMEX_FONT_FAMILY,
});

// The landing stays mounted while the form is open so the tiles can fly back; it is
// hidden from focus and assistive technology once they have left the screen.
export const StyledAccessBento = styled<'div', { $scattered: boolean }>(
  'div',
  ({ $scattered }) => ({
    gridArea: '1 / 1',
    minWidth: 0,
    boxSizing: 'border-box',
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gridAutoRows: 'minmax(160px, 1fr)',
    gap: '16px',
    padding: 'clamp(16px, 3vw, 40px)',
    visibility: $scattered ? 'hidden' : 'visible',
    transitionProperty: 'visibility',
    transitionDuration: '0s',
    transitionDelay: $scattered ? '1s' : '0s',
    [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr)', gridAutoRows: 'minmax(160px, auto)' },
  })
);

export const StyledAccessTile = styled<'div', AccessTileStyleProps>(
  'div',
  ({ $scattered, $scatter, $tone, $index, $size }) => ({
    ...TILE_TONES[$tone],
    minWidth: 0,
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: $size === 'wide' ? 'flex-end' : 'space-between',
    gap: $size === 'hero' ? '24px' : '16px',
    padding: $size === 'hero' ? 'clamp(24px, 3vw, 40px)' : '24px',
    borderRadius: '28px',
    gridColumn: $size ? 'span 2' : 'auto',
    gridRow: $size === 'hero' ? 'span 2' : 'auto',
    transform: $scattered
      ? `translate(${$scatter[0]}, ${$scatter[1]}) rotate(${$scatter[2]})`
      : 'none',
    opacity: $scattered ? 0 : 1,
    transitionProperty: 'transform, opacity',
    transitionDuration: '.9s, .6s',
    transitionTimingFunction: EASE_IN_OUT,
    transitionDelay: `${($index % 3) * 0.06}s`,
    [NARROW]: { gridColumn: 'auto', gridRow: 'auto' },
    [REDUCED_MOTION]: STILL,
  })
);

export const StyledAccessMark = styled('div', {
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  fontSize: '20px',
  fontWeight: 700,
  letterSpacing: '-.01em',
});

export const StyledHeroCopy = styled('div', {
  display: 'flex',
  flexDirection: 'column',
  gap: '18px',
});

export const StyledAccessHeadline = styled('h1', {
  margin: 0,
  fontSize: 'clamp(32px, 3.6vw, 50px)',
  lineHeight: 1.03,
  letterSpacing: '-.035em',
  fontWeight: 800,
});

export const StyledAccessLead = styled('p', {
  margin: 0,
  maxWidth: '540px',
  fontSize: 'clamp(17px, 1.5vw, 20px)',
  lineHeight: 1.5,
  color: MUTED_ON_LIGHT,
});

export const StyledAccessActions = styled('div', {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '14px',
});

const pillButton = {
  minHeight: '54px',
  paddingTop: '0',
  paddingBottom: '0',
  paddingLeft: '30px',
  paddingRight: '30px',
  borderRadius: '999px',
  fontFamily: 'inherit',
  fontSize: '17px',
  fontWeight: 600,
  cursor: 'pointer',
  transitionProperty: 'transform, box-shadow',
  transitionDuration: '.2s',
  ':hover': { transform: 'translateY(-2px)', boxShadow: '0 10px 24px rgba(0, 0, 0, .18)' },
  ':active': { transform: 'none' },
  ':focus-visible': { outline: `3px solid ${P.teal500}`, outlineOffset: '3px' },
  [REDUCED_MOTION]: STILL,
};

export const StyledPrimaryButton = styled('button', {
  ...pillButton,
  border: 0,
  background: P.redDark,
  color: P.white,
});

export const StyledGhostButton = styled('button', {
  ...pillButton,
  border: `1.5px solid ${P.teal800}`,
  background: 'transparent',
  color: P.teal800,
});

export const StyledTileCopy = styled('div', {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
});

export const StyledTileTitle = styled('h2', {
  margin: 0,
  fontSize: '22px',
  fontWeight: 700,
  letterSpacing: '-.01em',
});

export const StyledTileDescription = styled('p', {
  margin: 0,
  fontSize: '15px',
  lineHeight: 1.4,
});

export const StyledAccessNote = styled('p', {
  margin: 0,
  fontSize: '15px',
  lineHeight: 1.5,
});

// Glyphs ---------------------------------------------------------------------

export const StyledGlyphBars = styled('span', {
  display: 'flex',
  alignItems: 'flex-end',
  gap: '5px',
  height: '44px',
});

export const StyledGlyphBar = styled<'i', { $height: number; $index: number }>(
  'i',
  ({ $height, $index }) => ({
    width: '9px',
    height: `${$height}%`,
    borderRadius: '4px',
    background: 'currentColor',
    transformOrigin: '50% 100%',
    animationName: { from: { transform: 'scaleY(.35)' }, to: { transform: 'scaleY(1)' } },
    animationDuration: '1.1s',
    animationTimingFunction: 'ease-in-out',
    animationIterationCount: 'infinite',
    animationDirection: 'alternate',
    animationDelay: `${$index * 0.15}s`,
    [REDUCED_MOTION]: STILL,
  })
);

export const StyledGlyphLine = styled('span', {
  position: 'relative',
  display: 'block',
  height: '44px',
});

export const StyledGlyphTrack = styled('span', {
  position: 'absolute',
  left: 0,
  right: 0,
  top: '21px',
  height: '2px',
  background: 'currentColor',
  opacity: 0.35,
});

export const StyledGlyphDot = styled('i', {
  position: 'absolute',
  top: '15px',
  left: 'calc(100% - 14px)',
  width: '14px',
  height: '14px',
  borderRadius: '50%',
  background: 'currentColor',
  animationName: { from: { left: 0 }, to: { left: 'calc(100% - 14px)' } },
  animationDuration: '2.2s',
  animationTimingFunction: EASE_IN_OUT,
  animationIterationCount: 'infinite',
  animationDirection: 'alternate',
  [REDUCED_MOTION]: STILL,
});

export const StyledGlyphRing = styled('span', {
  position: 'relative',
  display: 'block',
  width: '44px',
  height: '44px',
});

export const StyledGlyphRingPulse = styled('i', {
  position: 'absolute',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  borderRadius: '50%',
  border: '2px solid currentColor',
  opacity: 0.4,
  animationName: {
    from: { transform: 'scale(.4)', opacity: 1 },
    to: { transform: 'scale(1)', opacity: 0.4 },
  },
  animationDuration: '1.8s',
  animationTimingFunction: 'ease-out',
  animationIterationCount: 'infinite',
  [REDUCED_MOTION]: STILL,
});

export const StyledGlyphRingCore = styled('i', {
  position: 'absolute',
  top: '14px',
  right: '14px',
  bottom: '14px',
  left: '14px',
  borderRadius: '50%',
  background: 'currentColor',
});

// Form -----------------------------------------------------------------------

export const StyledAccessFormLayer = styled('div', {
  gridArea: '1 / 1',
  minWidth: 0,
  boxSizing: 'border-box',
  position: 'relative',
  display: 'grid',
  placeItems: 'center',
  padding: '32px clamp(24px, 5vw, 64px)',
});

export const StyledAccessCard = styled('div', {
  width: '100%',
  maxWidth: '480px',
  boxSizing: 'border-box',
  display: 'grid',
  placeItems: 'center',
  padding: 'clamp(24px, 4vw, 40px)',
  borderRadius: '32px',
  background: P.teal800,
  color: P.white,
  boxShadow: '0 30px 80px rgba(0, 30, 40, .3)',
  animationName: {
    from: { opacity: 0, transform: 'scale(.7) rotate(-4deg)' },
    to: { opacity: 1, transform: 'none' },
  },
  animationDuration: '.9s',
  animationDelay: '.35s',
  animationTimingFunction: EASE_OUT,
  animationFillMode: 'backwards',
  [REDUCED_MOTION]: { ...STILL, animationDelay: '0s' },
});

export const StyledAccessForm = styled('form', {
  width: '100%',
  maxWidth: '400px',
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
});

export const StyledFormIntro = styled('div', {
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

export const StyledFormHeading = styled('h1', {
  margin: 0,
  fontSize: '34px',
  lineHeight: 1.1,
  letterSpacing: '-.02em',
  fontWeight: 700,
});

export const StyledFormLead = styled('p', {
  margin: 0,
  fontSize: '16px',
  lineHeight: 1.5,
  color: MUTED_ON_TEAL,
});

export const StyledAccessField = styled('div', {
  display: 'flex',
  flexDirection: 'column',
  gap: '7px',
});

export const StyledAccessLabel = styled('label', {
  fontSize: '14px',
  fontWeight: 600,
});

export const StyledAccessInput = styled('input', {
  width: '100%',
  height: '50px',
  boxSizing: 'border-box',
  paddingTop: '0',
  paddingBottom: '0',
  paddingLeft: '16px',
  paddingRight: '16px',
  borderRadius: '14px',
  border: '1.5px solid #6FA9B7',
  background: 'rgba(255, 255, 255, .08)',
  color: P.white,
  fontFamily: 'inherit',
  fontSize: '16px',
  fontWeight: 500,
  transitionProperty: 'border-color, box-shadow',
  transitionDuration: '.2s',
  ':focus': {
    outline: 'none',
    borderColor: MUTED_ON_TEAL,
    boxShadow: '0 0 0 4px rgba(160, 214, 226, .3)',
  },
});

export const StyledAccessHint = styled('span', {
  fontSize: '13px',
  color: MUTED_ON_TEAL,
});

export const StyledAccessError = styled('p', {
  margin: 0,
  fontSize: '15px',
  fontWeight: 600,
  color: '#FFB3C0',
});

export const StyledSubmitButton = styled('button', {
  ...pillButton,
  minHeight: '56px',
  marginTop: '4px',
  border: 0,
  background: P.white,
  color: P.teal800,
  fontWeight: 700,
  ':focus-visible': { outline: `3px solid ${MUTED_ON_TEAL}`, outlineOffset: '3px' },
  ':disabled': { opacity: 0.6, cursor: 'progress' },
});

export const StyledLinkButton = styled('button', {
  alignSelf: 'flex-start',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  minHeight: '44px',
  paddingTop: '0',
  paddingBottom: '0',
  paddingLeft: '4px',
  paddingRight: '4px',
  border: 0,
  background: 'none',
  color: MUTED_ON_TEAL,
  fontFamily: 'inherit',
  fontSize: '15px',
  fontWeight: 700,
  cursor: 'pointer',
  ':hover': { textDecoration: 'underline' },
  ':focus-visible': { outline: `3px solid ${MUTED_ON_TEAL}`, outlineOffset: '3px' },
});

export const StyledAccessSwitch = styled('div', {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '6px',
  fontSize: '15px',
  color: MUTED_ON_TEAL,
});

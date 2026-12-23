import { styled } from 'baseui';

import { BANAMEX_FONT_FAMILY, BANAMEX_PALETTE } from '../theme/banamex-theme';

const P = BANAMEX_PALETTE;
const NIGHT = '#001E27';
const MUTED_ON_NIGHT = '#C4E4EB';
const MUTED_ON_WHITE = '#4A6A73';
const LINK_ON_WHITE = '#00707F';
const FIELD_BORDER = '#6E949E';
const ERROR_ON_WHITE = '#B00020';
const EASE_IN_OUT = 'cubic-bezier(.77, 0, .18, 1)';
const EASE_OUT = 'cubic-bezier(.16, 1, .3, 1)';
const REDUCED_MOTION = '@media (prefers-reduced-motion: reduce)';
const STILL = { animationDuration: '.01ms', animationDelay: '0s', transitionDuration: '.01ms' };
const LAYER_PADDING = 'clamp(24px, 5vw, 64px)';

export const StyledAccessStage = styled('main', {
  position: 'relative',
  display: 'grid',
  minHeight: '100vh',
  overflow: 'hidden',
  background: NIGHT,
  color: P.white,
  fontFamily: BANAMEX_FONT_FAMILY,
});

export const StyledAccessTerrain = styled('canvas', {
  position: 'absolute',
  top: 0,
  left: 0,
  width: '100%',
  height: '100%',
  pointerEvents: 'none',
});

// The landing stays mounted while the form is open so it can slide back; it is hidden
// from focus and assistive technology once it has lifted away.
export const StyledAccessLanding = styled<'div', { $hidden: boolean }>('div', ({ $hidden }) => ({
  gridArea: '1 / 1',
  position: 'relative',
  minWidth: 0,
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  gap: '36px',
  padding: LAYER_PADDING,
  transform: $hidden ? 'translateY(-50px)' : 'none',
  opacity: $hidden ? 0 : 1,
  visibility: $hidden ? 'hidden' : 'visible',
  transitionProperty: 'transform, opacity, visibility',
  transitionDuration: '.7s, .42s, 0s',
  transitionTimingFunction: EASE_IN_OUT,
  transitionDelay: $hidden ? '0s, 0s, .7s' : '0s',
  [REDUCED_MOTION]: STILL,
}));

export const StyledAccessMark = styled('div', {
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  fontSize: '20px',
  fontWeight: 700,
  letterSpacing: '-.01em',
});

export const StyledAccessIntro = styled('div', {
  display: 'flex',
  flexDirection: 'column',
  gap: '22px',
  maxWidth: '760px',
});

export const StyledAccessEyebrow = styled('p', {
  margin: 0,
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  fontSize: '14px',
  fontWeight: 700,
  letterSpacing: '.14em',
  textTransform: 'uppercase',
  color: MUTED_ON_NIGHT,
  '::before': { content: '""', width: '28px', height: '2px', background: P.red },
});

export const StyledAccessHeadline = styled('h1', {
  margin: 0,
  fontSize: 'clamp(40px, 5.4vw, 76px)',
  lineHeight: 1.03,
  letterSpacing: '-.035em',
  fontWeight: 800,
});

export const StyledAccessLead = styled('p', {
  margin: 0,
  maxWidth: '540px',
  fontSize: 'clamp(17px, 1.5vw, 20px)',
  lineHeight: 1.5,
  color: MUTED_ON_NIGHT,
});

export const StyledAccessActions = styled('div', {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '14px',
  marginTop: '6px',
});

export const StyledAccessNote = styled('p', {
  margin: 0,
  fontSize: '14px',
  lineHeight: 1.5,
  color: MUTED_ON_NIGHT,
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
  ':hover': { transform: 'translateY(-2px)', boxShadow: '0 10px 24px rgba(0, 0, 0, .28)' },
  ':active': { transform: 'none' },
  ':focus-visible': { outline: `3px solid ${P.teal200}`, outlineOffset: '3px' },
  [REDUCED_MOTION]: STILL,
};

export const StyledPrimaryButton = styled('button', {
  ...pillButton,
  border: 0,
  background: P.white,
  color: P.teal800,
});

export const StyledGhostButton = styled('button', {
  ...pillButton,
  border: `1.5px solid ${P.white}`,
  background: 'transparent',
  color: P.white,
});

// Form -----------------------------------------------------------------------

export const StyledAccessFormLayer = styled('div', {
  gridArea: '1 / 1',
  position: 'relative',
  minWidth: 0,
  boxSizing: 'border-box',
  display: 'grid',
  placeItems: 'center',
  padding: `32px ${LAYER_PADDING}`,
});

export const StyledAccessCard = styled('div', {
  width: '100%',
  maxWidth: '480px',
  boxSizing: 'border-box',
  display: 'grid',
  placeItems: 'center',
  padding: 'clamp(24px, 4vw, 40px)',
  borderRadius: '32px',
  background: P.white,
  color: P.teal800,
  boxShadow: '0 30px 80px rgba(0, 30, 40, .28)',
  animationName: {
    from: { opacity: 0, transform: 'translateY(46px)' },
    to: { opacity: 1, transform: 'none' },
  },
  animationDuration: '.9s',
  animationDelay: '.3s',
  animationTimingFunction: EASE_OUT,
  animationFillMode: 'backwards',
  [REDUCED_MOTION]: STILL,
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
  color: MUTED_ON_WHITE,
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
  border: `1.5px solid ${FIELD_BORDER}`,
  background: P.white,
  color: P.teal800,
  fontFamily: 'inherit',
  fontSize: '16px',
  fontWeight: 500,
  transitionProperty: 'border-color, box-shadow',
  transitionDuration: '.2s',
  ':focus': {
    outline: 'none',
    borderColor: P.teal500,
    boxShadow: '0 0 0 4px rgba(0, 130, 148, .3)',
  },
});

export const StyledAccessHint = styled('span', {
  fontSize: '13px',
  color: MUTED_ON_WHITE,
});

export const StyledAccessError = styled('p', {
  margin: 0,
  fontSize: '15px',
  fontWeight: 600,
  color: ERROR_ON_WHITE,
});

export const StyledSubmitButton = styled('button', {
  ...pillButton,
  minHeight: '56px',
  marginTop: '4px',
  border: 0,
  background: P.redDark,
  color: P.white,
  fontWeight: 700,
  ':focus-visible': { outline: `3px solid ${P.teal500}`, outlineOffset: '3px' },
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
  color: LINK_ON_WHITE,
  fontFamily: 'inherit',
  fontSize: '15px',
  fontWeight: 700,
  cursor: 'pointer',
  ':hover': { textDecoration: 'underline' },
  ':focus-visible': { outline: `3px solid ${P.teal500}`, outlineOffset: '3px' },
});

export const StyledAccessSwitch = styled('div', {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '6px',
  fontSize: '15px',
  color: MUTED_ON_WHITE,
});

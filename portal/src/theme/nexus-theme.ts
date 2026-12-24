import { LightTheme } from 'baseui';

import type { Theme } from 'baseui';
import type { Typography } from 'baseui/themes';

/**
 * The Nexus look: deep teal primary, red accent, light teal surfaces, rounded cards
 * and pill buttons, in the open typeface Figtree (loaded by main.tsx).
 */
export const NEXUS_PALETTE = {
  teal900: '#001E22',
  teal800: '#003746',
  teal700: '#005162',
  teal600: '#00707F', // links: the lightest teal that is readable on every page background
  teal500: '#008294',
  teal200: '#A0D6E2',
  teal100: '#DAE9EE',
  teal50: '#EDF6F7',
  red: '#FF1B44',
  redDark: '#E4002B',
  green: '#02AD59',
  white: '#FFFFFF',
} as const;

export const NEXUS_FONT_FAMILY =
  '"Figtree Variable", Figtree, system-ui, "Helvetica Neue", Helvetica, Arial, sans-serif';

const P = NEXUS_PALETTE;

// Base Web stores the family on every typography level, so each one is overridden.
const typography = Object.fromEntries(
  // cast: Object.keys widens to string[]; the keys are exactly the theme's typography levels
  (Object.keys(LightTheme.typography) as (keyof Typography)[]).map((level) => [
    level,
    { fontFamily: NEXUS_FONT_FAMILY },
  ])
);

export const NEXUS_OVERRIDES = {
  colors: {
    // Foundation colours: Base Web derives its semantic tokens from these.
    primaryA: P.teal800,
    primary: P.teal800,
    accent: P.teal500,
    negative: P.redDark,
    positive: P.green,

    backgroundSecondary: P.teal50,
    backgroundTertiary: P.teal100,
    backgroundInversePrimary: P.teal800,
    borderOpaque: P.teal100,
    borderSelected: P.red,

    buttonPrimaryFill: P.teal800,
    buttonPrimaryText: P.white,
    buttonPrimaryHover: P.teal700,
    buttonPrimaryActive: P.teal900,
    buttonSecondaryFill: P.teal50,
    buttonSecondaryText: P.teal800,
    buttonSecondaryHover: P.teal100,
    buttonSecondaryActive: P.teal200,

    linkText: P.teal600,
    linkVisited: P.teal600,
    linkHover: P.teal800,
    linkActive: P.teal900,

    tickFillSelected: P.teal800,
    tickFillSelectedHover: P.teal700,
    tickFillSelectedHoverActive: P.teal900,
    toggleFillChecked: P.teal800,
    sliderHandleFill: P.teal800,
    menuFillHover: P.teal50,
    listHeaderFill: P.white,
    tableHeadBackgroundColor: P.teal50,
    tableStripedBackground: P.teal50,
    progressbarTrackFill: P.teal100,
    fileUploaderBorderColorActive: P.teal500,
  },
  borders: {
    radius300: '12px',
    radius400: '16px',
    radius500: '24px',
    buttonBorderRadius: '999px',
    buttonBorderRadiusMini: '999px',
    checkboxBorderRadius: '4px',
    inputBorderRadius: '12px',
    inputBorderRadiusMini: '8px',
    popoverBorderRadius: '16px',
    surfaceBorderRadius: '16px',
  },
  lighting: {
    shadow400: '0 2px 8px rgba(0, 55, 70, 0.08)',
    shadow500: '0 4px 16px rgba(0, 55, 70, 0.10)',
    shadow600: '0 8px 24px rgba(0, 55, 70, 0.12)',
    shadow700: '0 6px 20px rgba(0, 55, 70, 0.25)',
  },
  typography,
} satisfies { [K in keyof Theme]?: object };

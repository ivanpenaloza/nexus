/**
 * Colours for charts. Text never wears these; they are for marks only.
 *
 * SERIES is a categorical order validated for colour-blind separation between
 * neighbours, so it must be used in this order and never cycled. SCALE is one hue
 * from light to dark, for magnitudes (heat maps, map cells, ordered bands).
 */
export const SERIES = [
  '#257de0',
  '#f47230',
  '#00b894',
  '#f2a600',
  '#ee7fac',
  '#008a17',
  '#6a4ce2',
  '#ec4647',
] as const;

export const REFERENCE_LINE = '#8a9ba1';
export const GRID = '#e3ecee';
export const TEXT = '#1b2b30';
export const TEXT_MUTED = '#56707a';

const SCALE_LIGHT = [218, 233, 238];
const SCALE_DARK = [0, 55, 70];

/** A step of the light-to-dark scale; `share` runs from 0 (lowest) to 1 (highest). */
export function scale(share: number): string {
  const t = Math.min(1, Math.max(0, share));
  const mix = SCALE_LIGHT.map((low, i) => Math.round(low + (SCALE_DARK[i] - low) * t));
  return `rgb(${mix.join(', ')})`;
}

/** Whether white is easier to read than black on a step of the scale. Either is above 4.5 to 1. */
export function isDarkStep(share: number): boolean {
  return share > 0.62;
}

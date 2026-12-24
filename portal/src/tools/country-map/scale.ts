import { formatKpi } from '../../components/format';

import type { Unit } from '../../api/types';

/** Light to dark: under the first cut, between the cuts, and from the last cut on. */
const LEVEL_COLORS = ['#B7D5DD', '#5DA3AE', '#00707F', '#003746'];
/** From much worse to much better. Never the only sign: the legend and table give numbers. */
const CHANGE_COLORS = ['#B25E00', '#E3B27A', '#E1E9EC', '#85B5E5', '#0B6BCB'];

export type ColorScale = { classes: { color: string; label: string }[]; cuts: number[] };
export type Axis = { low: number; high: number; ticks: { at: number; label: string }[] };

const isShare = (unit: Unit) => unit !== 'number';
const clean = (value: number) => Number(value.toPrecision(10));

/** The smallest round step (1, 2, 3, 4 or 5 times a power of ten) that is not under `raw`. */
export function niceStep(raw: number): number {
  if (!(raw > 0)) return 0.01;
  const power = 10 ** Math.floor(Math.log10(raw));
  const factor = [1, 2, 3, 4, 5, 10].find((f) => f * power >= raw * (1 - 1e-9)) ?? 10;
  return clean(factor * power);
}

function quantile(sorted: number[], share: number): number {
  return sorted[Math.round((sorted.length - 1) * share)] ?? 0;
}

// --- Numbers as text ------------------------------------------------------------------

export const formatValue = (value: number | null, unit: Unit) => formatKpi(value, unit);

/** A distance between two values; between two percentages it is counted in points. */
export function formatGap(value: number, unit: Unit): string {
  if (!isShare(unit)) return formatKpi(value, unit);
  const points = (value * 100).toFixed(1);
  return `${points} ${points === '1.0' ? 'point' : 'points'}`;
}

/** A change with its sign, as −2.7 points or +0.4. */
export function formatChange(value: number, unit: Unit): string {
  const text = formatGap(Math.abs(value), unit);
  if (/^0(\.0+)?( |$)/.test(text)) return text;
  return `${value < 0 ? '−' : '+'}${text}`;
}

/** A round number of a legend or an axis, with only the decimals its step needs. */
function formatRound(value: number, unit: Unit, step: number, asChange: boolean): string {
  const factor = isShare(unit) ? 100 : 1;
  const decimals = Math.max(0, -Math.floor(Math.log10(step * factor) + 1e-9));
  const size = Math.abs(clean(value * factor)).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const sign = value < 0 ? '−' : asChange && value > 0 ? '+' : '';
  return `${sign}${size}${isShare(unit) && !asChange ? '%' : ''}`;
}

// --- Colours and axes -----------------------------------------------------------------

/** Four fixed steps around the middle value, the same for every month and version. */
export function levelScale(values: number[], unit: Unit): ColorScale {
  const sorted = [...values].sort((a, b) => a - b);
  const step = niceStep((quantile(sorted, 0.9) - quantile(sorted, 0.1)) / 3);
  const middle = Math.round(quantile(sorted, 0.5) / step) * step;
  const cuts = [clean(middle - step), clean(middle), clean(middle + step)];
  const [a, b, c] = cuts.map((cut) => formatRound(cut, unit, step, false));
  const labels = [`under ${a}`, `${a} to ${b}`, `${b} to ${c}`, `${c} or more`];
  return { cuts, classes: LEVEL_COLORS.map((color, i) => ({ color, label: labels[i] })) };
}

/** Five steps around no change: orange is worse and blue is better. */
export function changeScale(values: number[], unit: Unit, isHigherBetter: boolean): ColorScale {
  const sizes = values.map(Math.abs).sort((a, b) => a - b);
  const step = niceStep(quantile(sizes, 0.9) / 2.5);
  const cuts = [-2 * step, -step, step, 2 * step].map(clean);
  const [a, b, c, d] = cuts.map((cut) => formatRound(cut, unit, step, true));
  const labels = [`${a} or less`, `${a} to ${b}`, `${b} to ${c}`, `${c} to ${d}`, `${d} or more`];
  const colors = isHigherBetter ? CHANGE_COLORS : [...CHANGE_COLORS].reverse();
  return { cuts, classes: colors.map((color, i) => ({ color, label: labels[i] })) };
}

export const colorOf = (scale: ColorScale, value: number) =>
  scale.classes[scale.cuts.filter((cut) => value >= cut).length].color;

/** An axis with round ends that holds every value, labelled at three places at most. */
export function axisOf(values: number[], unit: Unit, asChange: boolean): Axis {
  const span = Math.max(...values) - Math.min(...values);
  const step = niceStep((span || Math.abs(values[0] ?? 0) || 1) / 3);
  const first = Math.floor(clean(Math.min(...values) / step));
  const last = Math.max(first + 1, Math.ceil(clean(Math.max(...values) / step)));
  const count = last - first;
  const marks = count % 2 === 0 ? [first, first + count / 2, last] : [first, last];
  return {
    low: clean(first * step),
    high: clean(last * step),
    ticks: marks.map((mark) => ({
      at: clean(mark * step),
      label: formatRound(clean(mark * step), unit, step, asChange),
    })),
  };
}

/** Where a value falls on the axis, from 0 to 100. */
export const share = (axis: Axis, value: number) =>
  ((value - axis.low) / (axis.high - axis.low)) * 100;

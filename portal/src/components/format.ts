import type { Unit } from '../api/types';

/** A KPI value as people read it: ratios as percentages, the rest with a few digits. */
export function formatKpi(value: number | null | undefined, unit: Unit = 'number'): string {
  if (value === null || value === undefined) return 'n/a';
  if (unit === 'ratio' || unit === 'percent') return `${(value * 100).toFixed(1)}%`;
  const size = Math.abs(value);
  if (size >= 1000) return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return value.toLocaleString('en-US', { maximumFractionDigits: size >= 10 ? 1 : 3 });
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** The parts of a plain day such as 2026-09-30, read without a time zone. */
export function dayParts(iso: string): { day: number; month: string; year: string } {
  const [year, month, day] = iso.split('-');
  return { day: Number(day), month: MONTHS[Number(month) - 1], year };
}

/** The days a file of records covers, as "1 to 30 Sep 2026". */
export function formatPeriod(from: string, to: string): string {
  const start = dayParts(from);
  const end = dayParts(to);
  const last = `${end.day} ${end.month} ${end.year}`;
  if (from === to) return last;
  if (start.year !== end.year) return `${start.day} ${start.month} ${start.year} to ${last}`;
  if (start.month !== end.month) return `${start.day} ${start.month} to ${last}`;
  return `${start.day} to ${last}`;
}

/** Turns a display name into an identifier: lower case, digits and hyphens. */
export function toKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

export const KEY_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

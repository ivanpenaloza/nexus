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

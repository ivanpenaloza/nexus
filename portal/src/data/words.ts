import { formatPeriod } from '../components/format';

import type { MarkName } from '../pipelines/marks';
import type { ColumnKind, Level, Named, Split, Table, TableState } from './types';

/** The levels of the medallion, in the order in which the data moves. */
export const LEVELS: Record<Level, { name: string; about: string; ink: string; surface: string }> =
  {
    bronze: { name: 'Bronze', about: 'As it arrived', ink: '#7A4319', surface: '#F8E9DC' },
    silver: { name: 'Silver', about: 'Clean', ink: '#44565D', surface: '#E8EDEF' },
    gold: { name: 'Gold', about: 'Ready to use', ink: '#6B4F00', surface: '#FBEFC4' },
    training: { name: 'Training set', about: 'In three parts', ink: '#00505C', surface: '#DDF0F3' },
  };

export const KINDS: Record<ColumnKind, string> = {
  id: 'Customer',
  day: 'Day',
  whole: 'Whole number',
  number: 'Number',
  text: 'Text',
  yes_no: 'Yes or no',
  personal: 'Personal',
};

export const SPLITS: Record<Split, { name: string; about: string }> = {
  train: { name: 'Training', about: 'The model learns from these' },
  validation: { name: 'Validation', about: 'To choose the best training' },
  test: { name: 'Test', about: 'To measure the model at the end' },
};
export const SPLIT_NAMES: Split[] = ['train', 'validation', 'test'];

/** How a table is now, with the mark of the pipelines that says the same. */
export function stateOf({ kind, state }: { kind: Table['kind']; state: TableState }): {
  word: string;
  mark: MarkName;
} {
  switch (state) {
    case 'empty':
      return { word: kind === 'table' ? 'No file yet' : 'Not made yet', mark: 'not_run' };
    case 'moving':
      return { word: kind === 'table' ? 'Being cleaned' : 'Being made', mark: 'running' };
    case 'paused':
      return { word: 'Waiting, paused', mark: 'waiting' };
    case 'ready':
      return { word: 'Ready', mark: 'finished' };
    case 'stopped':
      return { word: 'Stopped', mark: 'failed' };
  }
}

/** "1 row", "2,400 rows" */
export const counted = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

export const daysWords = (days: [string, string] | null | undefined) =>
  days ? formatPeriod(...days) : '';

/** "12%", "0.4%", "under 0.1%" */
export function shareWords(share: number): string {
  const percent = share * 100;
  if (percent > 0 && percent < 0.1) return 'under 0.1%';
  return `${percent.toFixed(percent < 10 ? 1 : 0).replace(/\.0$/, '')}%`;
}

/** "14 kB", "2.4 MB" */
export function sizeWords(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  const mb = bytes / 1_000_000;
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

export const namesWords = (names: Named[]) => names.map(({ name }) => name).join(' and ');

const DAY_MS = 86_400_000;
/** Days since 1970, to place a day on a line. */
export const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

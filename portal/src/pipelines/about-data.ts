import type { BlockInfo } from './types';

/** Pipelines that clean, join or prepare tables. Nexus starts them when their data changes. */
export const isAboutData = (blocks: Pick<BlockInfo, 'stage'>[]) =>
  blocks.some((block) => block.stage === 'data');

/** The one that takes files from bronze to silver. Only a new file starts it. */
export const isCleaning = (blocks: Pick<BlockInfo, 'block'>[]) =>
  blocks.some((block) => block.block.startsWith('data.clean@'));

type Joined = { table: string; columns?: string[]; within?: number | null };

const isJoined = (value: unknown): value is Joined =>
  typeof value === 'object' && value !== null && 'table' in value;

/** "bureau (score), at most 30 days old" */
function joinedWords({ table, columns = [], within = null }: Joined): string {
  const only = columns.length ? ` (${columns.join(', ')})` : '';
  return `${table}${only}${within === null ? '' : `, at most ${within} days old`}`;
}

/** A setting that is a list or a group of values, as people read it. Empty when it has none. */
export function dataWords(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(dataWords).join(value.some(isJoined) ? '; ' : ', ');
  }
  if (isJoined(value)) return joinedWords(value);
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value)
      .map(([name, one]) => `${name} ${dataWords(one)}`)
      .join(', ');
  }
  return String(value);
}

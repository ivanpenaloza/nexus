import { clockWithSeconds } from '../time';

import type { LogLine } from '../types';

export type Level = 'all' | 'warn' | 'error';
/** A line with its place in the whole log, which stays the same when some are hidden. */
export type Numbered = LogLine & { number: number };

const LEVELS: Record<Level, LogLine['level'][]> = {
  all: ['INFO', 'WARN', 'ERROR'],
  warn: ['WARN', 'ERROR'],
  error: ['ERROR'],
};

export const filterLines = (lines: LogLine[], level: Level): Numbered[] =>
  lines
    .map((line, i) => ({ ...line, number: i + 1 }))
    .filter((line) => LEVELS[level].includes(line.level));

/** The numbers of the lines with these words. */
export function findLines(lines: Numbered[], words: string): number[] {
  const wanted = words.trim().toLowerCase();
  if (!wanted) return [];
  return lines
    .filter((line) => line.text.toLowerCase().includes(wanted))
    .map((line) => line.number);
}

/** Cuts a text where the words are, so that they can be coloured. */
export function splitAt(text: string, words: string): { text: string; isFound: boolean }[] {
  const wanted = words.trim().toLowerCase();
  if (!wanted) return [{ text, isFound: false }];
  const parts = [];
  let from = 0;
  for (let at; (at = text.toLowerCase().indexOf(wanted, from)) >= 0; from = at + wanted.length) {
    if (at > from) parts.push({ text: text.slice(from, at), isFound: false });
    parts.push({ text: text.slice(at, at + wanted.length), isFound: true });
  }
  if (from < text.length) parts.push({ text: text.slice(from), isFound: false });
  return parts;
}

export const textOf = (lines: LogLine[], zone: string) =>
  lines
    .map((line) =>
      [line.at ? clockWithSeconds(line.at, zone) : '', line.level.padEnd(5), line.text].join('  ')
    )
    .join('\n') + '\n';

/** Gives the browser a text to save as a file. */
export function saveText(name: string, text: string) {
  const address = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  URL.revokeObjectURL(address);
}

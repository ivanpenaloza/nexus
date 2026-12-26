import { clock, lasted, shortDay } from '../time';
import { isAgain } from './words';

import type { RunRow } from '../types';

/** A bar of the grid, in pixels. */
export type Bar = { run: RunRow; seconds: number | null; height: number; isCut: boolean };
export type PlacedNote = { run: number; day: string; text: string; left: number; top: number };

const MOST = 3;
const LINE_HEIGHT = 18;
/** Room for the mark above a bar. */
const MARK = 18;

/** Why a run stands out, the fullest words first; none when it does not. */
function wordsOf({ run, seconds, isCut }: Bar, zone: string, titles: Map<string, string>) {
  const also = (words: string) =>
    isCut && seconds !== null ? [`${words}, after ${lasted(seconds)}`, words] : [words];
  if (run.state === 'failed')
    return also(`failed${run.failed_block ? ` in ${run.failed_block.title}` : ''}`);
  if (run.state !== 'succeeded') return [];
  if (run.is_late && run.finished_at) return also(`ended late, at ${clock(run.finished_at, zone)}`);
  const again = run.cells.find(isAgain);
  if (again) return also(`${titles.get(again.id) ?? again.id} worked on try ${again.attempts}`);
  return isCut && seconds !== null ? [`took ${lasted(seconds)}`] : [];
}

/**
 * Writes beside the bars why a few of them stand out, the newest first, and only where the words
 * cover no other bar. The panel says the same of the ones that find no room.
 */
export function placeNotes(props: {
  bars: Bar[];
  titles: Map<string, string>;
  zone: string;
  /** Between the middles of two bars. */
  step: number;
  /** From the top of the drawing to the line where the bars stand. */
  base: number;
  /** Heights already taken by other words at the right, from the top. */
  taken: number | null;
}): PlacedNote[] {
  const { bars, titles, zone, step, base, taken } = props;
  const width = bars.length * step;
  const placed: (PlacedNote & { right: number })[] = [];
  const topOf = (bar: Bar) => base - bar.height - MARK;

  /** Whether some words fit at one side of a bar, and where. */
  const fit = (i: number, day: string, text: string, isRight: boolean) => {
    const length = (day.length + text.length + 1) * 6.7 + 8;
    const middle = i * step + step / 2;
    const left = isRight ? middle + 12 : middle - 12 - length;
    const right = left + length;
    const under = bars.filter((_, b) => b !== i && (b + 1) * step > left && b * step < right);
    const top = Math.min(topOf(bars[i]), ...under.map((bar) => topOf(bar) - LINE_HEIGHT));
    const isFree =
      left >= 0 &&
      right <= width &&
      top >= 0 &&
      placed.every(
        (other) =>
          other.right < left || other.left > right || Math.abs(other.top - top) >= LINE_HEIGHT
      ) &&
      (taken === null || right < width - 160 || Math.abs(taken - top) >= LINE_HEIGHT);
    return isFree ? { run: bars[i].run.number, day, text, left, top, right } : undefined;
  };

  for (let i = bars.length - 1; i >= 0 && placed.length < MOST; i--) {
    const day = shortDay(bars[i].run.as_of);
    const tries = wordsOf(bars[i], zone, titles).flatMap((text) => [
      () => fit(i, day, text, true),
      () => fit(i, day, text, false),
    ]);
    for (const attempt of tries) {
      const note = attempt();
      if (!note) continue;
      placed.push(note);
      break;
    }
  }
  return placed.map(({ right: _right, ...note }) => note);
}

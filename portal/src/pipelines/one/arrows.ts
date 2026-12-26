import { useEffect, useRef } from 'react';

import type { KeyboardEvent, RefObject } from 'react';
import type { Choice, Choose } from './choice';

const MOVES: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Goes on a view that holds the places where the arrow keys can land, each with `data-place`. */
export const placeOf = (run?: number, block?: string) => `${run ?? ''}|${block ?? ''}`;

/**
 * Left and right change the run, up and down the block, Escape leaves both. Before the first run
 * there is "all runs", and above the first block "all blocks". The focus follows the choice.
 */
export function useArrows(props: {
  /** Numbers of the runs, oldest first. */
  runs: number[];
  blocks: string[];
  choice: Choice;
  choose: Choose;
  /** The view has no place for all the runs together. */
  needsRun?: boolean;
}): { host: RefObject<HTMLDivElement>; onKeyDown: (event: KeyboardEvent) => void } {
  const { runs, blocks, choice, choose, needsRun } = props;
  const host = useRef<HTMLDivElement>(null);
  const isMoving = useRef(false);

  useEffect(() => {
    if (!isMoving.current) return;
    isMoving.current = false;
    const place = placeOf(choice.run, choice.block);
    host.current
      ?.querySelector<HTMLElement>(`[data-place="${CSS.escape(place)}"]`)
      ?.focus({ preventScroll: true });
  }, [choice.run, choice.block]);

  const onKeyDown = (event: KeyboardEvent) => {
    const run = choice.run === undefined ? -1 : runs.indexOf(choice.run);
    const block = choice.block === undefined ? -1 : blocks.indexOf(choice.block);
    const first = needsRun ? 0 : -1;
    let next: [number, number];
    if (event.key in MOVES) {
      const [right, down] = MOVES[event.key];
      next = [
        Math.min(runs.length - 1, Math.max(first, run + right)),
        Math.min(blocks.length - 1, Math.max(-1, block + down)),
      ];
    } else if (event.key === 'Home') next = [0, block];
    else if (event.key === 'End') next = [runs.length - 1, block];
    else if (event.key === 'Escape') next = [needsRun ? run : -1, -1];
    else return;
    event.preventDefault();
    if (next[0] === run && next[1] === block) return;
    isMoving.current = true;
    choose({ run: runs[next[0]], block: blocks[next[1]] }, true);
  };
  return { host, onKeyDown };
}

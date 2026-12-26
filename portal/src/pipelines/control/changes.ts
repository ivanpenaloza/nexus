import { BLOCK_WORDS, markOfBlock, markOfRun, RUN_WORDS } from '../marks';
import { listed, lowerFirst, plural } from './words';

import type { MarkName } from '../marks';
import type { Connection, RunBlock, RunDetail } from '../types';

/** What a person can mark a run or a block as. */
export type MarkState = 'succeeded' | 'failed' | 'skipped';

type After = {
  mark: MarkName;
  word: string;
  why?: string;
  tone: 'kept' | 'changed' | 'bad';
};

/** What an action would do, said before it is done. Nothing here changes anything. */
export type Plan = {
  rows: { block: RunBlock; after: After }[];
  /** The whole run afterwards. Only a mark says it. */
  run?: After;
  head: string;
  end: string;
  /** Why it cannot be done. */
  problem?: string;
};

const WORDS: Record<MarkState, { word: string; mark: MarkName }> = {
  succeeded: { word: 'Finished', mark: 'finished' },
  failed: { word: 'Failed', mark: 'failed' },
  skipped: { word: 'Skipped', mark: 'not_run' },
};

/** It is still to come: it did not start, or waits for another try. */
export const isWaiting = (block: RunBlock) =>
  block.state === 'waiting' || block.state === 'queued' || block.state === 'retrying';

/** `skipped` is only for a block that has never started. */
export const canSkip = (block: RunBlock) =>
  block.attempts.length === 0 && (isWaiting(block) || block.state === 'not_run');

/** A block marked as finished by hand did not finish a try, so it left no file. */
const hasFile = (block: RunBlock) =>
  block.state === 'succeeded' && block.attempts[block.attempts.length - 1]?.state === 'succeeded';

const parentsOf = (id: string, connections: Connection[]) => [
  ...new Set(connections.filter((one) => one.to === id).map((one) => one.from)),
];

/** The blocks that come after one, near or far. */
export function laterThan(id: string, connections: Connection[]): Set<string> {
  const found = new Set<string>();
  const visit = (one: string) => {
    for (const { from, to } of connections) {
      if (from !== one || found.has(to)) continue;
      found.add(to);
      visit(to);
    }
  };
  visit(id);
  return found;
}

function asItIs(block: RunBlock): After {
  if (block.state === 'succeeded') return { mark: 'finished', word: 'Kept', tone: 'kept' };
  return {
    mark: markOfBlock({ state: block.state, attempts: block.attempts.length }),
    word: block.state === 'running' ? 'Goes on' : `Stays ${lowerFirst(BLOCK_WORDS[block.state])}`,
    tone: 'kept',
  };
}

const NOT_RUN: After = { mark: 'not_run', word: 'Will not run', tone: 'changed' };

export function planStop(run: RunDetail): Plan {
  const rows = run.blocks.map((block) => {
    if (block.state === 'running') {
      const why = 'Its work so far is lost';
      return {
        block,
        after: { mark: 'stopped', word: 'Stops now', why, tone: 'changed' } as After,
      };
    }
    return { block, after: isWaiting(block) ? NOT_RUN : asItIs(block) };
  });
  const stops = run.blocks.filter((block) => block.state === 'running').map((block) => block.title);
  const kept = run.blocks.filter((block) => block.state === 'succeeded').length;
  const rest = run.blocks.filter(isWaiting).length;
  const parts = [
    kept && `${plural(kept, 'finished block')} ${kept > 1 ? 'are' : 'is'} kept`,
    rest && `${rest} will not run`,
  ].filter(Boolean);
  return {
    rows,
    head: stops.length
      ? `${listed(stops)} ${stops.length > 1 ? 'stop' : 'stops'}.`
      : 'No block is running now.',
    end: parts.length ? `${parts.join(', ')}.` : '',
  };
}

/** Runs `from` and all that come after it, or everything, in the same run. */
export function planAgain(run: RunDetail, connections: Connection[], from?: string): Plan {
  const later = from ? laterThan(from, connections) : undefined;
  const isChosen = (id: string) => !later || id === from || later.has(id);
  const stateOf = new Map(run.blocks.map((block) => [block.id, block]));
  const canRun = (id: string): boolean =>
    parentsOf(id, connections).every((parent) => {
      const block = stateOf.get(parent);
      return isChosen(parent) ? canRun(parent) : Boolean(block && hasFile(block));
    });
  const rows = run.blocks.map((block) => {
    if (!isChosen(block.id)) return { block, after: asItIs(block) };
    if (!canRun(block.id)) {
      const after: After = { mark: 'not_run', word: 'Cannot run', tone: 'bad' };
      return { block, after };
    }
    const attempt = block.attempts.length + 1;
    const word = `${attempt > 1 ? 'Runs again' : 'Runs'}, try ${attempt}`;
    return { block, after: { mark: 'again', word, tone: 'changed' } as After };
  });
  const runs = rows.filter(({ after }) => after.tone === 'changed').length;
  const kept = rows.filter(({ block, after }) => after.tone === 'kept' && hasFile(block)).length;
  const isStuck = rows.some(({ after }) => after.tone === 'bad');
  if (isStuck) {
    return {
      rows,
      head: 'This cannot run.',
      end: 'It needs a file that an earlier block did not leave. Choose an earlier block.',
      problem: 'Choose an earlier block.',
    };
  }
  return {
    rows,
    head:
      runs === run.blocks.length
        ? `All ${runs} blocks run again.`
        : `${plural(runs, 'block')} ${runs > 1 ? 'run' : 'runs'} again${kept ? `, ${kept} ${kept > 1 ? 'are' : 'is'} kept` : ''}.`,
    end: '',
  };
}

const runAsItIs = (run: RunDetail): After => ({
  mark: markOfRun(run),
  word: `Stays ${lowerFirst(RUN_WORDS[run.state])}`,
  tone: 'kept',
});

const nothing = (run: RunDetail, problem: string): Plan => ({
  rows: run.blocks.map((block) => ({ block, after: asItIs(block) })),
  run: runAsItIs(run),
  head: 'Nothing would change.',
  end: '',
  problem,
});

function planMarkRun(run: RunDetail, as: MarkState): Plan {
  if (as === 'skipped') return nothing(run, 'Only a block can be skipped.');
  const { word, mark } = WORDS[as];
  if (run.state === as) return nothing(run, `The run is already ${word}.`);
  const isGoing = run.state === 'running' || run.state === 'queued';
  if (isGoing && as === 'failed')
    return nothing(run, 'To end a run that is still running, use Stop run.');
  if (run.state === 'stopped' && as === 'failed')
    return nothing(run, 'A stopped run already counts as failed in Airflow.');
  return {
    rows: run.blocks.map((block) => {
      if (block.state === 'running') {
        const why = 'Leaves no file';
        return { block, after: { mark, word: `Ends now, marked ${word}`, why, tone: 'changed' } };
      }
      if (isWaiting(block)) return { block, after: { ...WORDS.skipped, tone: 'changed' } as After };
      return { block, after: asItIs(block) };
    }),
    run: { mark, word: `Marked ${word}`, tone: 'changed' },
    head: `The run shows ${word}, with your name.`,
    end: isGoing
      ? 'The block that is running ends now and its work is lost.'
      : 'Only the word on the run changes. No block runs.',
  };
}

export function planMark(
  run: RunDetail,
  connections: Connection[],
  as: MarkState,
  id?: string
): Plan {
  const chosen = run.blocks.find((block) => block.id === id);
  if (!chosen) return planMarkRun(run, as);
  const { word, mark } = WORDS[as];
  if (chosen.state === as) return nothing(run, `${chosen.title} is already ${word}.`);
  if (as === 'skipped' && !canSkip(chosen))
    return nothing(run, `${chosen.title} has already started, so it cannot be skipped.`);
  if (as === 'failed' && chosen.state === 'stopped')
    return nothing(run, 'A stopped block already counts as failed in Airflow.');

  const later = laterThan(chosen.id, connections);
  const isOpen = (block: RunBlock) =>
    later.has(block.id) && block.state !== 'succeeded' && block.state !== 'running';
  const stateOf = new Map(run.blocks.map((block) => [block.id, block.state]));
  // They have all they wait for, so Airflow starts them, but the file they need is not there.
  const failing = run.blocks.filter(
    (block) =>
      as === 'succeeded' &&
      isOpen(block) &&
      parentsOf(block.id, connections).includes(chosen.id) &&
      parentsOf(block.id, connections).every(
        (parent) => parent === chosen.id || stateOf.get(parent) === 'succeeded'
      )
  );
  const rows = run.blocks.map((block): Plan['rows'][number] => {
    if (block === chosen) {
      const start = block.state === 'running' ? 'Ends now, marked' : 'Marked';
      const why = as === 'succeeded' && !hasFile(block) ? 'Leaves no file' : undefined;
      return { block, after: { mark, word: `${start} ${word}`, why, tone: 'changed' } };
    }
    if (failing.includes(block)) {
      const why = `${chosen.title} left no file`;
      return { block, after: { mark: 'failed', word: 'Runs, then fails', why, tone: 'bad' } };
    }
    if (!isOpen(block)) return { block, after: asItIs(block) };
    if (as === 'skipped') return { block, after: { ...WORDS.skipped, tone: 'changed' } };
    return { block, after: isWaiting(block) ? NOT_RUN : asItIs(block) };
  });

  const others = run.blocks.filter((block) => block.state === 'running' && block !== chosen);
  const isLast = later.size === 0;
  const ending = endAfterMark(run, chosen, as, failing.length > 0, isLast);
  const when = others.length ? ` when ${listed(others.map((block) => block.title))} ends` : '';
  const end = ending
    ? `Run ${run.number} ends as ${RUN_WORDS[ending]}${when}.`
    : `The blocks after it still wait for others, so run ${run.number} stays ${lowerFirst(RUN_WORDS[run.state])}.`;
  const names = listed(failing.map((block) => block.title));
  return {
    rows,
    run: ending
      ? {
          mark: markOfRun({ state: ending, is_late: false }),
          word: ending === run.state ? runAsItIs(run).word : `Ends as ${RUN_WORDS[ending]}`,
          tone: ending === run.state ? 'kept' : 'changed',
        }
      : runAsItIs(run),
    head:
      as === 'succeeded'
        ? `${chosen.title} leaves no file.`
        : as === 'skipped'
          ? 'It will not run, and it has no files.'
          : chosen.attempts.length === 0
            ? 'It will not run.'
            : `${chosen.title} shows Failed, with your name.`,
    end: failing.length
      ? `${names} ${failing.length > 1 ? 'start and fail' : 'starts and fails'}, because ${chosen.title} left no file. ${end}`
      : end,
  };
}

/** How the run ends after one of its blocks is marked; undefined when the mark does not end it. */
function endAfterMark(
  run: RunDetail,
  chosen: RunBlock,
  as: MarkState,
  hasFailing: boolean,
  isLast: boolean
): 'succeeded' | 'failed' | undefined {
  if (as === 'failed' || hasFailing) return 'failed';
  if (as === 'succeeded' && !isLast) return undefined;
  const isBroken = run.blocks.some((block) => block !== chosen && block.state === 'failed');
  return isBroken ? 'failed' : 'succeeded';
}

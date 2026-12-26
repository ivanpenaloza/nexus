import { BAR_COLORS, BLOCK_WORDS } from '../marks';
import { blockPath, chosenPath } from '../paths';
import { clockWithSeconds, lasted } from '../time';
import { places } from './expected';

import type { BlockState, RunState } from '../types';
import type { Bar } from './timeline';

const AS_RUN: Record<BlockState, RunState> = {
  waiting: 'queued',
  queued: 'queued',
  running: 'running',
  retrying: 'failed', // the try that is drawn ended with a problem
  succeeded: 'succeeded',
  failed: 'failed',
  stopped: 'stopped',
  skipped: 'stopped',
  not_run: 'stopped',
};
export const colorOf = (state: BlockState) => BAR_COLORS[AS_RUN[state]];

/** Everything about a bar in one sentence. */
export function barWords(bar: Bar): string {
  const { block } = bar;
  const whose = bar.isRun ? '' : `${block.pipeline_name ?? 'Another project'}, `;
  const run = block.run === null ? '' : `run ${block.run}`;
  const name = bar.name ?? 'A block of another project';
  const time =
    bar.state === 'running'
      ? `since ${clockWithSeconds(bar.from)}`
      : `${clockWithSeconds(bar.from)} to ${clockWithSeconds(bar.to)}, ${lasted((bar.to - bar.from) / 1000)}`;
  const about = bar.name ? `${name} (${whose}${run})` : name;
  return `${about}: ${BLOCK_WORDS[bar.state].toLowerCase()} ${time}. ${bar.isRun ? 'At most ' : ''}${places(bar.places)}.`;
}

/** Where a bar leads; nowhere when it belongs to another project. */
export function barLink({ block, isRun }: Bar): string | null {
  const { project, pipeline, run } = block;
  if (project === null || pipeline === null || run === null) return null;
  if (isRun || block.block === null) return chosenPath(project, pipeline, run);
  return blockPath(project, pipeline, run, block.block);
}

import { isUnfinished, useRun } from '../hooks';

import type {
  BlockInfo,
  BlockState,
  RunBlock,
  RunBrief,
  RunCell,
  RunDetail,
  RunRow,
} from '../types';

/** The run someone chose: at once with what the grid knows, and soon with everything. */
export type ChosenRun = {
  run: RunBrief & { version: number };
  blocks: RunBlock[];
  /** Missing while it loads. */
  detail?: RunDetail;
};

const fromCell = (cell: RunCell, info: BlockInfo | undefined): RunBlock => ({
  ...cell,
  title: info?.title ?? cell.id,
  usual_seconds: info?.usual_seconds ?? null,
  retry_at: null,
  metrics: [],
  message: null,
  attempts: Array.from({ length: cell.attempts }, (_, i) => ({
    attempt: i + 1,
    // Only the newest try is known by the grid.
    ...(i + 1 === cell.attempts
      ? {
          state: cell.state,
          started_at: cell.started_at,
          finished_at: cell.finished_at,
          seconds: cell.seconds,
        }
      : { state: 'failed' as const, started_at: null, finished_at: null, seconds: null }),
    message: null,
  })),
});

/** The blocks of a run that is over wait for nothing: they did not run. */
export function settled<T extends { state: BlockState }>(
  run: Pick<RunBrief, 'state'>,
  blocks: T[]
) {
  if (isUnfinished(run.state)) return blocks;
  return blocks.map((block) =>
    block.state === 'waiting' || block.state === 'queued'
      ? { ...block, state: 'not_run' as const }
      : block
  );
}

export function useChosenRun(
  of: { project: string; key: string; blocks: BlockInfo[] },
  number: number | undefined,
  runs: RunRow[]
): { chosen?: ChosenRun; error: unknown } {
  const query = useRun(of.project, of.key, number);
  if (number === undefined) return { error: null };
  // While another run loads, the query still holds the one before.
  const detail = query.data?.number === number ? query.data : undefined;
  if (detail)
    return {
      chosen: { run: detail, blocks: settled(detail, detail.blocks), detail },
      error: null,
    };
  const row = runs.find((run) => run.number === number);
  if (!row) return { error: query.error };
  const blocks = row.cells.map((cell) =>
    fromCell(
      cell,
      of.blocks.find((block) => block.id === cell.id)
    )
  );
  return { chosen: { run: row, blocks }, error: query.error };
}

import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

export const VIEWS = ['grid', 'graph', 'gantt'] as const;
export type View = (typeof VIEWS)[number];

/** How many runs the grid can show. */
export const SHOWN = [30, 50, 100] as const;

/** What the person is looking at. It lives in the address, so links and the back button work. */
export type Choice = {
  view: View;
  /** Nothing: all the runs. */
  run?: number;
  /** Nothing: all the blocks. */
  block?: string;
  tab?: string;
  shown: number;
};

/** `isStep`: one of many small moves, such as an arrow key; the back button skips it. */
export type Choose = (change: Partial<Choice>, isStep?: boolean) => void;

/** What the panel is about. */
export type Subject = 'pipeline' | 'run' | 'block' | 'cell';
export const subjectOf = ({ run, block }: Pick<Choice, 'run' | 'block'>): Subject => {
  if (run === undefined) return block ? 'block' : 'pipeline';
  return block ? 'cell' : 'run';
};

function read(params: URLSearchParams): Choice {
  const run = Number(params.get('run'));
  return {
    view: VIEWS.find((view) => view === params.get('view')) ?? 'grid',
    run: Number.isInteger(run) && run > 0 ? run : undefined,
    block: params.get('block') || undefined,
    tab: params.get('tab') || undefined,
    shown: SHOWN.find((count) => String(count) === params.get('shown')) ?? SHOWN[0],
  };
}

function write(choice: Choice): URLSearchParams {
  const params = new URLSearchParams();
  if (choice.view !== 'grid') params.set('view', choice.view);
  if (choice.run !== undefined) params.set('run', String(choice.run));
  if (choice.block) params.set('block', choice.block);
  if (choice.tab) params.set('tab', choice.tab);
  if (choice.shown !== SHOWN[0]) params.set('shown', String(choice.shown));
  return params;
}

export function useChoice(): [Choice, Choose] {
  const [params, setParams] = useSearchParams();
  const choice = useMemo(() => read(params), [params]);
  const choose = useCallback<Choose>(
    (change, isStep = false) =>
      setParams(
        (now) => {
          const before = read(now);
          const after = { ...before, ...change };
          // Each subject has its own tabs.
          if (!change.tab && subjectOf(before) !== subjectOf(after)) after.tab = undefined;
          return write(after);
        },
        { replace: isStep }
      ),
    [setParams]
  );
  return [choice, choose];
}

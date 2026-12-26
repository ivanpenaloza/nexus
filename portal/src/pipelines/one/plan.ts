import type { Connection } from '../types';

type Step = { id: string; usual_seconds: number | null };
export type Expected = Map<string, { from: number; to: number }>;

/**
 * When each block would run, in seconds, if all took their usual time and none waited for a
 * place. `known` has the blocks that already started; the others follow them.
 */
export function planOf(
  steps: Step[],
  connections: Connection[],
  known: Expected = new Map()
): Expected {
  const plan: Expected = new Map(known);
  const visit = (id: string, seen: string[]): number => {
    const done = plan.get(id);
    if (done) return done.to;
    const before = connections.filter((c) => c.to === id && !seen.includes(c.from));
    const from = Math.max(0, ...before.map((c) => visit(c.from, [...seen, id])));
    const to = from + (steps.find((step) => step.id === id)?.usual_seconds ?? 0);
    plan.set(id, { from, to });
    return to;
  };
  for (const step of steps) visit(step.id, []);
  return plan;
}

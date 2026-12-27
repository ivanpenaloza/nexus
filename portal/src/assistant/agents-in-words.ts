import type { AgentStep } from './types';

/** What Nexus says while a tool works, and once it has. A test of the API checks these words. */
const DONE: Record<string, string> = {
  Asking: 'Asked',
  Choosing: 'Chose',
  Comparing: 'Compared',
  Giving: 'Gave',
  Looking: 'Looked',
  Opening: 'Opened',
  Preparing: 'Prepared',
  Ranking: 'Ranked',
  Reading: 'Read',
};
const THINKING = 'Thinking';
const SHARING_WORK = 'Giving work to the specialists'; // the lines of the agents already say it

export function asDone(doing: string): string {
  return doing.replace(/^\w+/, (word) => DONE[word] ?? word);
}

/** The agents that the orchestrator asked, in the order it did. */
export function askedOf(steps: AgentStep[]): AgentStep[] {
  return steps.filter((step) => step.agent !== 'orchestrator');
}

/** What the orchestrator read or did by itself. */
export function ownWork(steps: AgentStep[]): string[] {
  const own = steps.find((step) => step.agent === 'orchestrator');
  return own?.did.filter((one) => one !== SHARING_WORK) ?? [];
}

const agents = (count: number) => `${count} ${count === 1 ? 'agent' : 'agents'}`;

/** What is going on now, in a few words. */
export function nowInWords(steps: AgentStep[], isWriting: boolean): string {
  const asked = askedOf(steps);
  const busy = asked.filter((step) => step.state === 'working').length;
  if (busy) return `Asking ${agents(busy)}`;
  const doing = steps.find((step) => step.agent === 'orchestrator')?.doing;
  if (doing && doing !== THINKING && doing !== SHARING_WORK) return doing;
  if (isWriting) return 'Writing the answer';
  if (asked.length) return 'Reading what they answered';
  return ownWork(steps).length ? THINKING : 'Reading your question';
}

export function workedInWords(steps: AgentStep[], isAnswered: boolean): string {
  const asked = askedOf(steps).length;
  if (asked) return `Asked ${agents(asked)}`;
  return isAnswered ? 'Answered' : 'Worked';
}

/** How long the question took, from the first agent to the last. */
export function secondsOf(steps: AgentStep[]): number {
  return Math.max(0, ...steps.map((step) => step.started + step.seconds));
}

export function timeInWords(seconds: number): string {
  if (seconds < 10) return `${Number(seconds.toFixed(1))} s`;
  const whole = Math.round(seconds);
  return whole < 60 ? `${whole} s` : `${Math.floor(whole / 60)} min ${whole % 60} s`;
}

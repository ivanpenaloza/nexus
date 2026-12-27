import { describe, expect, it } from 'vitest';

import { asDone, nowInWords, ownWork, timeInWords, workedInWords } from '../agents-in-words';

import type { AgentStep } from '../types';

const step = (agent: AgentStep['agent'], more: Partial<AgentStep> = {}): AgentStep => ({
  id: agent,
  agent,
  title: agent,
  state: 'working',
  doing: '',
  did: [],
  seconds: 1,
  started: 0,
  ...more,
});

describe('what the chat says of its agents', () => {
  it('says what is going on now', () => {
    const own = (doing: string, did: string[] = []) => step('orchestrator', { doing, did });
    const done = step('models', { state: 'done' });
    const sharing = own('Giving work to the specialists');
    expect(nowInWords([], false)).toBe('Reading your question');
    expect(nowInWords([own('Thinking')], false)).toBe('Reading your question');
    expect(nowInWords([own('Reading your projects')], false)).toBe('Reading your projects');
    expect(nowInWords([own('Thinking', ['Reading your projects'])], false)).toBe('Thinking');
    expect(nowInWords([own('Thinking')], true)).toBe('Writing the answer');
    expect(nowInWords([sharing, step('models'), step('training')], false)).toBe('Asking 2 agents');
    expect(nowInWords([sharing, done, step('training')], false)).toBe('Asking 1 agent');
    expect(nowInWords([sharing, done], false)).toBe('Reading what they answered');
  });

  it('counts only the agents that were asked', () => {
    const own = step('orchestrator', {
      did: ['Giving work to the specialists', 'Opening a screen'],
    });
    expect(ownWork([own])).toEqual(['Opening a screen']);
    expect(workedInWords([own], true)).toBe('Answered');
    expect(workedInWords([own], false)).toBe('Worked');
    expect(workedInWords([own, step('models'), step('training')], true)).toBe('Asked 2 agents');
  });

  it('turns what it does into what it did', () => {
    expect(asDone('Reading how risk was trained')).toBe('Read how risk was trained');
    expect(asDone('Preparing: start it')).toBe('Prepared: start it');
    expect(asDone('Something else')).toBe('Something else');
  });

  it('writes times that are easy to read', () => {
    expect([0, 7.64, 9.97, 33.8, 59.7, 125].map(timeInWords)).toEqual([
      '0 s',
      '7.6 s',
      '10 s',
      '34 s',
      '1 min 0 s',
      '2 min 5 s',
    ]);
  });
});

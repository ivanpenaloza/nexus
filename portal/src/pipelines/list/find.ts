import { useSearchParams } from 'react-router-dom';

import { idOf, isRunning, modeWords } from './words';

import type { Pipeline } from '../types';

export type Situation = 'all' | 'running' | 'failed' | 'person';
export type Order = 'person' | 'last' | 'next' | 'name' | 'project';
export type View = 'cards' | 'table';

export type Search = {
  words: string;
  situation: Situation;
  project: string;
  wanted: string;
  order: Order;
  isReversed: boolean;
  view: View;
};
const DEFAULTS: Search = {
  words: '',
  situation: 'all',
  project: '',
  wanted: '',
  order: 'person',
  isReversed: false,
  view: 'cards',
};

/** What is searched for, kept in the address so that going back finds it again. */
export function useSearch(): [Search, (change: Partial<Search>) => void] {
  const [query, setQuery] = useSearchParams();
  const search: Search = {
    words: query.get('words') ?? DEFAULTS.words,
    situation: oneOf(['all', 'running', 'failed', 'person'], query.get('situation')),
    project: query.get('project') ?? DEFAULTS.project,
    wanted: oneOf(['', 'on', 'pausing', 'paused'], query.get('wanted')),
    order: oneOf(['person', 'last', 'next', 'name', 'project'], query.get('order')),
    isReversed: query.get('isReversed') === 'true',
    view: oneOf(['cards', 'table'], query.get('view')),
  };
  const change = (part: Partial<Search>) => {
    const next = Object.entries({ ...search, ...part })
      .filter(([name, value]) => value !== DEFAULTS[name as keyof Search])
      .map(([name, value]) => [name, String(value)]);
    setQuery(new URLSearchParams(next), { replace: true });
  };
  return [search, change];
}

/** The value when it is one of the options, else the first of them. */
const oneOf = <T extends string>(options: [T, ...T[]], value: string | null): T =>
  options.find((option) => option === value) ?? options[0];

export const isFiltered = ({ words, situation, project, wanted }: Search) =>
  Boolean(words.trim() || project || wanted) || situation !== 'all';

export const IS_IN: Record<Situation, (pipeline: Pipeline) => boolean> = {
  all: () => true,
  running: isRunning,
  failed: ({ last_run }) => last_run?.state === 'failed',
  person: ({ needs_person }) => needs_person !== null,
};

/** Those that match everything except the situation, which has its own counts. */
export function matching(pipelines: Pipeline[], { words, project, wanted }: Search): Pipeline[] {
  const wantedWords = words.toLowerCase().split(/\s+/).filter(Boolean);
  return pipelines.filter((p) => {
    const text = [p.name, p.project_name, p.engine_id, modeWords(p)].join(' ').toLowerCase();
    return (
      wantedWords.every((word) => text.includes(word)) &&
      (!project || p.project === project) &&
      (!wanted || p.wanted === wanted)
    );
  });
}

const LAST = '\uffff'; // after every date
const lastMoment = ({ last_run }: Pipeline) => last_run?.started_at ?? last_run?.expected_at ?? '';

function urgency(pipeline: Pipeline): number {
  if (IS_IN.failed(pipeline)) return 0;
  if (IS_IN.person(pipeline)) return 1;
  if (IS_IN.running(pipeline)) return 2;
  return pipeline.wanted === 'paused' ? 4 : 3;
}

const COMPARE: Record<Order, (a: Pipeline, b: Pipeline) => number> = {
  person: (a, b) => urgency(a) - urgency(b),
  last: (a, b) => lastMoment(b).localeCompare(lastMoment(a)),
  next: (a, b) => (a.next_runs[0] ?? LAST).localeCompare(b.next_runs[0] ?? LAST),
  name: (a, b) => a.name.localeCompare(b.name),
  project: (a, b) => a.project_name.localeCompare(b.project_name),
};

export function ordered(pipelines: Pipeline[], { order, isReversed }: Search): Pipeline[] {
  const sorted = [...pipelines].sort(
    (a, b) => COMPARE[order](a, b) || a.name.localeCompare(b.name) || idOf(a).localeCompare(idOf(b))
  );
  return isReversed ? sorted.reverse() : sorted;
}

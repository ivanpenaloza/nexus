import { counted, daysWords, SPLITS } from '../../data/words';
import { featuresOf, whyNot } from './choice';

import type { Split, Table, TableDetail, TableState } from '../../data/types';
import type { MarkName } from '../../pipelines/marks';

/** What the person has pressed: `source:KEY`, `feature:KEY/NAME`, `outcome:KEY`, `store` or a split. */
export type Focus = string;

export type Details = {
  kind: string;
  name: string;
  about: string;
  facts: [string, string][];
  checks: string[];
  /** The table to open for more. */
  table: string | null;
  /** The pipeline that makes it, where its steps, its log and its code are. */
  pipeline: { key: string; run?: number } | null;
};

/** One pipeline cleans every table, so the run of this one has to be said. */
function cleanedBy(table: TableDetail): Details['pipeline'] {
  const run = table.versions.find(({ layer, run: made }) => layer === 'bronze' && made)?.run;
  return run ? { key: run.pipeline, run: run.number } : null;
}
const madeBy = (table: TableDetail | undefined): Details['pipeline'] =>
  table?.pipeline ? { key: table.pipeline.key } : null;

const CLEANING = [
  'Columns and types are right',
  'No row is repeated',
  'Bad rows are kept apart, with the reason',
];
const JOINING = [
  'Uses only what was known on that day',
  'Joining adds no rows',
  'A version never changes',
];

export function aboutSource(table: TableDetail): Details {
  const { bronze, silver } = table.levels;
  const problem = whyNot(table);
  return {
    kind: table.outcome ? 'Source, with what happened later' : 'Source',
    name: table.name,
    about: table.description || 'Files that people upload, cleaned by Nexus.',
    facts: [
      ['Newest file', bronze ? `Version ${bronze.number}, ${counted(bronze.rows, 'row')}` : 'None'],
      ['Clean', silver ? `Version ${silver.number}, ${counted(silver.rows, 'row')}` : 'Not yet'],
      ...(table.days ? [['Days', daysWords(table.days)] as [string, string]] : []),
      ...(problem ? [['Cannot be used', problem] as [string, string]] : []),
      ...(table.state === 'stopped' && table.problem
        ? [['Why it stopped', table.problem] as [string, string]]
        : []),
    ],
    checks: CLEANING,
    table: table.key,
    pipeline: cleanedBy(table),
  };
}

export function aboutFeature(table: TableDetail, name: string, gold: TableDetail): Details {
  const rule = table.rules?.columns.find((column) => column.name === name);
  const limits =
    rule && (rule.least !== null || rule.most !== null)
      ? `${rule.least ?? 'any'} to ${rule.most ?? 'any'}`
      : null;
  return {
    kind: 'Feature',
    name,
    about: `The newest value of ${table.name} that was already known on each day.`,
    facts: [
      ['Comes from', table.name],
      ...(limits ? [['Allowed values', limits] as [string, string]] : []),
      ['Kept in', `${gold.name}, gold`],
    ],
    checks: JOINING.slice(0, 2),
    table: table.key,
    pipeline: madeBy(gold),
  };
}

export function aboutOutcome(table: TableDetail): Details {
  const known = table.rules?.known_after;
  return {
    kind: 'What the model predicts',
    name: table.outcome ?? table.name,
    about: `The column of ${table.name} that says yes or no for each customer. It is only known later, so it is the answer that the model learns to predict, and never a feature.`,
    facts: [
      ['Comes from', table.name],
      ...(known ? [['Known after', counted(known, 'day')] as [string, string]] : []),
      ['Kept in', 'The training set, not in gold'],
    ],
    checks: ['Only outcomes that are complete', 'Never used as a feature'],
    table: table.key,
    pipeline: cleanedBy(table),
  };
}

export const aboutStore = (gold: TableDetail): Details => ({
  kind: 'Feature store',
  name: gold.name,
  about: 'Every feature together. Each version is kept, and every model of the project can use it.',
  facts: [
    ['One row for', 'Each customer and day'],
    ['Rows', gold.rows === null ? 'Not made yet' : gold.rows.toLocaleString('en-US')],
    ['Used by', gold.used_by.map(({ name }) => name).join(', ') || 'Nothing yet'],
  ],
  checks: JOINING,
  table: gold.key,
  pipeline: madeBy(gold),
});

const SPLIT_CHECKS: Record<Split, string[]> = {
  train: ['No customer is in two parts'],
  validation: ['No customer is in two parts'],
  test: ['Later than the training data', 'Your code never sees it'],
};

export function aboutSplit(split: Split, training: TableDetail | undefined): Details {
  const part = partsOf(training)?.[split];
  return {
    kind: split === 'test' ? 'Closed data' : 'Training set',
    name: SPLITS[split].name,
    about: {
      train: 'The model learns from these customers.',
      validation: 'To compare trainings and choose the best one.',
      test: 'It opens only when you make a version.',
    }[split],
    facts: part
      ? [
          ['Rows', part.rows.toLocaleString('en-US')],
          ['Customers', part.customers.toLocaleString('en-US')],
          ['Days', daysWords(part.days)],
        ]
      : [['Rows', 'Not made yet']],
    checks: SPLIT_CHECKS[split],
    table: training?.key ?? null,
    pipeline: madeBy(training),
  };
}

const newest = (table: TableDetail | undefined) =>
  table?.versions.find((version) => version.layer === 'training' && version.is_current);
export const partsOf = (training: TableDetail | undefined) => newest(training)?.detail.parts;

/** Whether the training set was made with an older version of the features. */
export function isBehind(training: TableDetail | undefined, gold: Table): boolean {
  const read = newest(training)?.sources.find(({ key }) => key === gold.key)?.number;
  return read !== undefined && read < (gold.levels.gold?.number ?? 0);
}

export type StageState = { mark: MarkName; word: string };

const STAGE: Record<TableState, StageState> = {
  empty: { mark: 'not_run', word: 'Not run yet' },
  moving: { mark: 'running', word: 'Running' },
  paused: { mark: 'waiting', word: 'Waiting, paused' },
  ready: { mark: 'finished', word: 'Finished' },
  stopped: { mark: 'failed', word: 'Stopped' },
};
export const stageOf = (state: TableState) => STAGE[state];

/** Several tables together are as the one that most needs to be looked at. */
export function together(states: TableState[]): TableState {
  const order: TableState[] = ['stopped', 'moving', 'paused', 'empty'];
  return order.find((state) => states.includes(state)) ?? (states.length ? 'ready' : 'empty');
}

export const canUse = (table: TableDetail) => !whyNot(table) && featuresOf(table).length > 0;

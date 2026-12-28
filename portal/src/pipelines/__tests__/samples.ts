import { addDays } from '../time';

import type {
  BlockDetail,
  BlockInfo,
  BlockLog,
  Engine,
  EngineBrief,
  Metric,
  PastJob,
  PastPreview,
  Pipeline,
  PipelineChoices,
  PipelineDetail,
  Pipelines,
  RunBrief,
  RunCell,
  RunDetail,
  RunPage,
  RunRow,
  Schedule,
  ScheduleItem,
} from '../types';

/** One story for tests: Thursday 24 December 2026, 09:01:10 in Mexico City. Run 30 is going. */
export const NOW = '2026-12-24T15:01:10Z';
export const PROJECT = 'sample-credit-card-default';
const TODAY = '2026-12-24';
const OK: EngineBrief = { state: 'ok', since: null, message: 'Airflow is healthy.' };
export const DOWN: EngineBrief = {
  state: 'down',
  since: '2026-12-24T14:58:00Z',
  message: 'Airflow is not answering. You see what Nexus knew until then.',
};

const metric = (
  name: string,
  label: string,
  value: number | string | null,
  unit: Metric['unit'] = 'number',
  limits: Partial<Pick<Metric, 'at_least' | 'at_most'>> = {}
): Metric => ({ name, label, value, unit, at_least: null, at_most: null, ...limits });

const plus = (moment: string, seconds: number) =>
  new Date(new Date(moment).getTime() + seconds * 1000).toISOString();

const BLOCKS: [string, string, BlockInfo['stage'], number, [number, number], number][] = [
  ['extract', 'Extract', 'extract', 11, [0, 0.5], 1],
  ['features', 'Features', 'features', 9, [1, 0.5], 1],
  ['score_new', 'Score version 3', 'score', 10, [2, 0], 1],
  ['score_production', 'Score version 2', 'score', 10, [2, 1], 1],
  ['evaluate', 'Evaluate', 'evaluate', 14, [3, 0.5], 2],
  ['check_limits', 'Check limits', 'check', 6, [4, 0.5], 1],
];
/** When each block starts and ends, in seconds after the run. */
const TIMES: [number, number][] = [
  [1, 12],
  [14, 23],
  [25, 35],
  [25, 34],
  [37, 51],
  [53, 59],
];

export const INFO: BlockInfo[] = BLOCKS.map(([id, title, stage, usual, at, places]) => ({
  id,
  title,
  stage,
  at,
  places,
  block: { extract: 'extract.sample@1', check: 'check.run@1' }[stage as string] ?? `${stage}.x@1`,
  about: 'Takes the customers of the day before, and those whose 90 days have just passed.',
  timeout_minutes: 30,
  usual_seconds: usual,
  fields:
    id === 'extract'
      ? [
          {
            name: 'max_no_state',
            label: 'Rows without a state, at most',
            help: '',
            unit: '%',
            per_run: true,
            kind: 'number',
            options: [],
            min: 0,
            max: 100,
            value: 5,
          },
          {
            name: 'rows',
            label: 'Customers in a day, about',
            help: '',
            unit: '',
            per_run: false,
            kind: 'number',
            options: [],
            min: 200,
            max: 50000,
            value: 4000,
          },
        ]
      : id === 'evaluate'
        ? [
            {
              name: 'save_evaluation',
              label: 'Save it as an evaluation of the project',
              help: '',
              unit: '',
              per_run: true,
              kind: 'choice',
              options: ['never', 'every run'],
              min: null,
              max: null,
              value: 'never',
            },
          ]
        : [],
  code: `def ${id}(ctx, config):\n    """What the block does."""\n    records = ctx.read("records")\n`,
}));

/** `kind`: how a day of the story went. */
type Kind = 'good' | 'late' | 'again' | 'failed' | 'running' | 'missed';

export function run(number: number, day: string, hour: number, kind: Kind = 'good'): RunRow {
  const expected = `${day}T${String(hour + 6).padStart(2, '0')}:00:00Z`;
  const started = plus(expected, 5);
  const extra = kind === 'late' ? 2100 : kind === 'again' ? 312 : 0;
  const cells = BLOCKS.map(([id], b): RunCell => {
    const [from, to] = TIMES[b];
    const cell = {
      id,
      attempts: 1,
      started_at: plus(started, from),
      finished_at: null,
      seconds: null,
    };
    if (kind === 'missed') return { ...cell, state: 'waiting', attempts: 0, started_at: null };
    if (kind === 'failed' && b === 0)
      return { ...cell, state: 'failed', finished_at: plus(started, 8), seconds: 7 };
    if (kind === 'failed') return { ...cell, state: 'not_run', attempts: 0, started_at: null };
    if (kind === 'running' && b === 4) return { ...cell, state: 'running' };
    if (kind === 'running' && b === 5)
      return { ...cell, state: 'waiting', attempts: 0, started_at: null };
    const late = kind === 'again' && b === 0 ? 0 : extra;
    return {
      ...cell,
      state: 'succeeded',
      attempts: kind === 'again' && b === 1 ? 2 : 1,
      started_at: plus(started, from + late),
      finished_at: plus(started, to + late),
      seconds: to - from,
    };
  });
  const seconds =
    kind === 'failed' ? 8 : kind === 'running' || kind === 'missed' ? null : 60 + extra;
  return {
    number,
    state: kind === 'failed' || kind === 'running' || kind === 'missed' ? kind : 'succeeded',
    trigger: number === 30 ? 'schedule' : 'sample',
    as_of: day,
    expected_at: expected,
    started_at: kind === 'missed' ? null : started,
    finished_at: seconds === null ? null : plus(started, seconds),
    seconds,
    is_late: kind === 'late',
    blocks_done: cells.filter((c) => c.state === 'succeeded').length,
    blocks_total: 6,
    current_block: kind === 'running' ? 'Evaluate' : null,
    failed_block: kind === 'failed' ? { id: 'extract', title: 'Extract' } : null,
    problem: kind === 'failed' ? '712 of 4,046 rows (17.6%) have no state. The limit is 5%.' : null,
    requested_by: null,
    version: 1,
    cells,
    tracks: {
      complete_rows: kind === 'failed' || kind === 'missed' ? null : 0.988 + (number % 7) / 1000,
      score_shift: kind === 'good' || kind === 'late' ? 0.008 + (number % 5) / 400 : null,
    },
  };
}

const brief = ({ version: _v, cells: _c, tracks: _t, ...rest }: RunRow): RunBrief => rest;

const KINDS: Record<number, Kind> = { 9: 'late', 14: 'again', 30: 'running' };
export const RUNS: RunRow[] = Array.from({ length: 30 }, (_, i) =>
  run(i + 1, addDays(TODAY, i - 29), 9, KINDS[i + 1])
);
export const RUN_PAGE: RunPage = { runs: RUNS, more: false };
const BRANCH_RUNS = Array.from({ length: 22 }, (_, i) =>
  run(i + 1, addDays(TODAY, i - 21), 7, i === 21 ? 'failed' : 'good')
);
const PRODUCTION_RUNS = Array.from({ length: 29 }, (_, i) => run(i + 1, addDays(TODAY, i - 28), 6));

const pipeline = (
  key: string,
  name: string,
  id: number,
  runs: RunRow[],
  more: Partial<Pipeline>
): Pipeline => ({
  project: PROJECT,
  project_name: 'Credit card default',
  role: 'owner',
  key,
  name,
  description: '',
  model: 'card-default',
  model_name: 'Card default',
  model_version: 3,
  mode: 'trial',
  version: 1,
  engine_id: `nexus-d00000${id}`,
  schedule: '0 9 * * *',
  schedule_text: 'Every day at 09:00',
  starts_with: null,
  timezone: 'America/Mexico_City',
  finish_by: '09:30',
  wanted: 'on',
  paused_by: null,
  paused_at: null,
  ready: 'ready',
  ready_problem: null,
  next_runs: [1, 2, 3, 4, 5].map((d) => `${addDays(TODAY, d)}T15:00:00Z`),
  usual_seconds: runs.length ? 60 : null,
  runs_total: runs.length,
  first_day: runs[0]?.as_of ?? null,
  last_run: runs.length ? brief(runs[runs.length - 1]) : null,
  recent: runs.slice(-14).map(brief),
  needs_person: null,
  ...more,
});

export const DAILY = pipeline('card-default-daily', 'Card default daily', 1, RUNS, {
  description: 'Scores the customers of each day with version 3, beside version 2.',
});
export const PRODUCTION = pipeline(
  'card-default-production',
  'Card default, production version',
  2,
  PRODUCTION_RUNS,
  {
    mode: 'production',
    model_version: 2,
    schedule: '0 6 * * *',
    schedule_text: 'Every day at 06:00',
    finish_by: '07:00',
    next_runs: [1, 2, 3, 4, 5].map((d) => `${addDays(TODAY, d)}T12:00:00Z`),
  }
);
export const BRANCHES = pipeline(
  'branch-applications',
  'Branch applications daily',
  3,
  BRANCH_RUNS,
  {
    schedule: '0 7 * * *',
    schedule_text: 'Every day at 07:00',
    finish_by: '07:30',
    next_runs: [1, 2, 3, 4, 5].map((d) => `${addDays(TODAY, d)}T13:00:00Z`),
    needs_person: 'The last run failed',
  }
);
export const TRAINING = pipeline('card-default-training', 'Card default training', 4, [], {
  mode: 'manual',
  model_version: null,
  schedule: '0 2 1 * *',
  schedule_text: 'Day 1 of each month at 02:00',
  finish_by: null,
  wanted: 'paused',
  paused_by: 'marta@nexus.example',
  paused_at: '2026-12-12T18:20:00Z',
  next_runs: [],
});
export const PIPELINES: Pipelines = {
  now: NOW,
  engine: OK,
  pipelines: [DAILY, PRODUCTION, BRANCHES, TRAINING],
};

export const DETAIL: PipelineDetail = {
  ...DAILY,
  now: NOW,
  engine: OK,
  blocks: INFO,
  connections: [
    { from: 'extract', to: 'features', output: 'records' },
    { from: 'features', to: 'score_new', output: 'features' },
    { from: 'features', to: 'score_production', output: 'features' },
    { from: 'score_new', to: 'evaluate', output: 'scored' },
    { from: 'score_production', to: 'evaluate', output: 'known_scored' },
    { from: 'evaluate', to: 'check_limits', output: 'report' },
  ],
  versions: [
    {
      number: 1,
      engine_id: 'nexus-d000001',
      mode: 'trial',
      model_version: 3,
      schedule: '0 9 * * *',
      schedule_text: 'Every day at 09:00',
      finish_by: '09:30',
      notes: '',
      created_by: 'diego@nexus.example',
      created_at: '2026-11-25T14:00:00Z',
      retired_at: null,
      runs: 30,
      changes: [],
    },
  ],
  tracks: [
    { name: 'complete_rows', label: 'Complete rows', unit: 'ratio', at_least: 0.97, at_most: null },
    { name: 'score_shift', label: 'Score shift', unit: 'number', at_least: null, at_most: 0.1 },
  ],
  tries: 3,
  retry_minutes: 5,
  files: [
    {
      name: 'nexus-d000001.py',
      content: 'from nexus_airflow import build\n\ndag = build(__file__)\n',
    },
    { name: 'nexus-d000001.json', content: '{\n  "dag_id": "nexus-d000001"\n}\n' },
  ],
};

export function runDetail(row: RunRow, more: Partial<RunDetail> = {}): RunDetail {
  const isGoing = row.state === 'running';
  return {
    ...brief(row),
    pipeline: DAILY.key,
    version: 1,
    engine_id: 'nexus-d000001',
    engine_run_id: row.trigger === 'sample' ? null : 'scheduled__2026-12-24T15:00:00+00:00',
    note: '',
    settings: {},
    blocks: row.cells.map((cell, b) => ({
      ...cell,
      title: BLOCKS[b][1],
      usual_seconds: BLOCKS[b][3],
      retry_at: null,
      attempts: Array.from({ length: cell.attempts }, (_, i) => ({
        attempt: i + 1,
        state: i + 1 < cell.attempts ? ('failed' as const) : cell.state,
        started_at: cell.started_at,
        finished_at: cell.finished_at,
        seconds: cell.seconds,
        message: i + 1 < cell.attempts ? 'The connection to the data was lost.' : null,
      })),
      metrics:
        cell.state === 'succeeded' && b === 0
          ? [
              metric('rows', 'Rows', 4120),
              metric('complete_rows', 'Complete rows', 0.994, 'ratio', { at_least: 0.97 }),
            ]
          : cell.state === 'succeeded' && (b === 2 || b === 3)
            ? [metric('average_score', 'Average score', 0.034, 'ratio')]
            : [],
      message: cell.state === 'failed' ? row.problem : null,
    })),
    actions: [
      { at: row.started_at ?? row.expected_at, user: '', text: 'The schedule started it.' },
    ],
    can: {
      stop: isGoing,
      again: !isGoing && row.trigger !== 'sample',
      again_as_new: !isGoing && row.trigger === 'sample',
      mark: row.trigger !== 'sample',
    },
    evaluation: null,
    ...more,
  };
}
export const LIVE_RUN = runDetail(RUNS[29]);
export const FAILED_RUN = runDetail(BRANCH_RUNS[21], { pipeline: BRANCHES.key });
export const BRANCH_PAGE: RunPage = { runs: BRANCH_RUNS, more: false };
export const PRODUCTION_PAGE: RunPage = { runs: PRODUCTION_RUNS, more: false };

export const FAILED_BLOCK: BlockDetail = {
  run: brief(BRANCH_RUNS[21]),
  info: INFO[0],
  block: FAILED_RUN.blocks[0],
  attempt: 1,
  problem: {
    kind: 'wrong',
    message: '712 of 4,046 rows (17.6%) have no state. The limit is 5%.',
    detail: null,
    setting: 'max_no_state',
    measure: 'Rows without a state',
    share: 0.176,
    limit: 0.05,
    rows: 4046,
    parts: [
      { label: 'Mobile app', rows: 634 },
      { label: 'Branch', rows: 57 },
      { label: 'Phone', rows: 21 },
    ],
  },
  metrics: [metric('no_state', 'Rows without a state', 0.176, 'ratio', { at_most: 0.05 })],
  inputs: [],
  outputs: [],
  settings: INFO[0].fields.map((field) => ({ ...field, changed: false })),
  rules: [],
  comparison: [],
  comparison_with: '',
  evaluation: null,
};

const column = (name: string, type: string, missing = 0) => ({ name, type, missing });
export const GOOD_BLOCK: BlockDetail = {
  ...FAILED_BLOCK,
  run: brief(RUNS[28]),
  info: INFO[4],
  block: runDetail(RUNS[28]).blocks[4],
  problem: null,
  metrics: [
    metric('auc', 'AUC', 0.781, 'ratio', { at_least: 0.75 }),
    metric('ks', 'KS', 0.417, 'ratio', { at_least: 0.35 }),
    metric('score_shift', 'Score shift', 0.012, 'number', { at_most: 0.1 }),
  ],
  inputs: [
    {
      name: 'known',
      from: { id: 'score_new', title: 'Score version 3' },
      kind: 'table',
      rows: 6000,
      bytes: 612_000,
      columns: [
        column('account_id', 'str'),
        column('score', 'float64'),
        column('state', 'str', 0.004),
      ],
      model_version: null,
      is_there: true,
    },
  ],
  outputs: [
    {
      name: 'report',
      from: null,
      kind: 'report',
      rows: null,
      bytes: null,
      columns: [],
      model_version: null,
      is_there: true,
    },
  ],
  settings: INFO[4].fields.map((field) => ({ ...field, changed: false })),
  comparison: [
    {
      name: 'auc',
      label: 'AUC',
      value: 0.781,
      baseline: 0.768,
      unit: 'ratio',
      higher_is_better: true,
    },
    {
      name: 'ks',
      label: 'KS',
      value: 0.417,
      baseline: 0.395,
      unit: 'ratio',
      higher_is_better: true,
    },
  ],
  comparison_with: 'version 2',
};

const line = (second: number, level: 'INFO' | 'WARN' | 'ERROR', text: string) => ({
  at: plus('2026-12-24T13:00:05Z', second),
  level,
  text,
  from: 'block' as const,
});
export const FAILED_LOG: BlockLog = {
  is_finished: true,
  lines: [
    line(0, 'INFO', 'Started Extract, try 1. This run is about 2026-12-24.'),
    line(1, 'INFO', 'Reading the statements closed on 23 Dec 2026'),
    line(3, 'INFO', '4,046 rows, 19 columns'),
    line(3, 'WARN', '634 rows without a state came from: Mobile app'),
    line(3, 'WARN', '57 rows without a state came from: Branch'),
    line(4, 'ERROR', '712 of 4,046 rows (17.6%) have no state. The limit is 5%.'),
    line(4, 'ERROR', 'Stopped. The same data would fail again, so there is no other try.'),
  ],
};

const item = (key: string, row: RunRow, finishBy: string): ScheduleItem => ({
  project: PROJECT,
  pipeline: key,
  at: row.expected_at,
  state: row.state,
  number: row.number,
  trigger: row.trigger,
  as_of: row.as_of,
  started_at: row.started_at,
  finished_at: row.finished_at,
  is_late: row.is_late,
  finish_by_at: `${row.as_of}T${finishBy}:00Z`,
  problem: row.problem,
});
const planned = (key: string, day: string, hour: string, finishBy: string): ScheduleItem => ({
  project: PROJECT,
  pipeline: key,
  at: `${day}T${hour}:00:00Z`,
  state: 'planned',
  number: null,
  trigger: 'schedule',
  as_of: day,
  started_at: null,
  finished_at: null,
  is_late: false,
  finish_by_at: `${day}T${finishBy}:00Z`,
  problem: null,
});
export const SCHEDULE: Schedule = {
  now: NOW,
  items: [
    ...RUNS.map((row) => item(DAILY.key, row, '15:30')),
    ...PRODUCTION_RUNS.map((row) => item(PRODUCTION.key, row, '13:00')),
    ...BRANCH_RUNS.map((row) => item(BRANCHES.key, row, '13:30')),
    ...[1, 2, 3, 4, 5, 6, 7].flatMap((d) => [
      planned(DAILY.key, addDays(TODAY, d), '15', '15:30'),
      planned(PRODUCTION.key, addDays(TODAY, d), '12', '13:00'),
      planned(BRANCHES.key, addDays(TODAY, d), '13', '13:30'),
    ]),
  ].filter((one) => one.at >= '2026-12-01' && one.at < '2027-01-01'),
};

export const PAST_JOBS: PastJob[] = [
  {
    id: 1,
    project: PROJECT,
    pipeline: DAILY.key,
    pipeline_name: DAILY.name,
    first: '2026-11-10',
    last: '2026-11-16',
    which: 'empty',
    state: 'running',
    total: 7,
    done: 3,
    failed: 0,
    created_by: 'lucia@nexus.example',
    created_at: '2026-12-24T14:55:00Z',
  },
];
export const PAST_PREVIEW: PastPreview = {
  count: 2,
  seconds: 120,
  days: [
    { day: '2026-11-23', will_run: true, has: null },
    { day: '2026-11-24', will_run: true, has: null },
    { day: '2026-11-25', will_run: false, has: { number: 1, state: 'succeeded' } },
  ],
};

export const ENGINE: Engine = {
  ...OK,
  now: NOW,
  version: '3.4.1',
  checked_at: NOW,
  screen: 'http://localhost:8280',
  places: { total: 3, used: 2, mb: 512 },
  parts: (['scheduler', 'reader', 'api', 'mlflow'] as const).map((name) => ({
    name,
    state: 'ok',
    last_at: plus(NOW, -3),
    history: [{ state: 'ok', from: '2026-12-24T11:00:00Z' }],
  })),
  running: [
    {
      project: PROJECT,
      pipeline: DAILY.key,
      pipeline_name: DAILY.name,
      run: 30,
      block: 'evaluate',
      title: 'Evaluate',
      state: 'running',
      places: 2,
      started_at: RUNS[29].cells[4].started_at,
      finished_at: null,
      usual_seconds: 14,
    },
  ],
  waiting: [
    {
      project: PROJECT,
      pipeline: DAILY.key,
      pipeline_name: DAILY.name,
      run: 30,
      block: 'check_limits',
      title: 'Check limits',
      state: 'waiting',
      places: 1,
      started_at: null,
      finished_at: null,
      usual_seconds: 6,
    },
  ],
  recent: RUNS[29].cells.slice(0, 4).map((cell, b) => ({
    project: PROJECT,
    pipeline: DAILY.key,
    pipeline_name: DAILY.name,
    run: 30,
    block: cell.id,
    title: BLOCKS[b][1],
    state: 'succeeded',
    places: 1,
    started_at: cell.started_at,
    finished_at: cell.finished_at,
    usual_seconds: BLOCKS[b][3],
  })),
  pipelines: PIPELINES.pipelines.map((p) => ({
    project: p.project,
    project_name: p.project_name,
    key: p.key,
    name: p.name,
    version: p.version,
    engine_id: p.engine_id,
    wanted: p.wanted,
    in_engine: p.wanted,
    read_at: plus(NOW, -20),
    problem: null,
  })),
  changes: [
    {
      at: '2026-12-12T18:20:00Z',
      user: 'marta@nexus.example',
      text: 'Paused Card default training',
    },
    {
      at: '2026-11-25T14:00:00Z',
      user: 'diego@nexus.example',
      text: 'Published Card default daily, version 1',
    },
  ],
};

export const CHOICES: PipelineChoices = {
  can_score: true,
  models: [
    {
      key: 'card-default',
      name: 'Card default',
      versions: [
        { number: 1, stage: 'retired', has_file: true },
        { number: 2, stage: 'production', has_file: true },
        { number: 3, stage: 'development', has_file: true },
      ],
    },
  ],
  evaluations: [
    {
      id: 12,
      name: 'August 2026',
      model_name: 'Card default',
      filename: 'card-default-2026-08.csv',
    },
  ],
};

/** The answer of the API to each address the screens ask for. */
export function answer(path: string): unknown {
  const [address, query = ''] = path.replace(/^\/api/, '').split('?');
  const exact: Record<string, unknown> = {
    '/accounts/session': { email: 'lucia@nexus.example' },
    '/health': { status: 'ok', environment: 'local' },
    '/shares': [],
    '/pipelines': PIPELINES,
    '/schedule': SCHEDULE,
    '/past-jobs': PAST_JOBS,
    '/engine': ENGINE,
    '/schedule-check': { text: 'Every day at 09:00', next_runs: DAILY.next_runs },
    '/projects': [
      {
        key: PROJECT,
        name: 'Credit card default',
        description: '',
        created_by: 'lucia@nexus.example',
        created_at: NOW,
        role: 'owner',
        models: 1,
        evaluations: 14,
        is_sample: true,
      },
    ],
    [`/projects/${PROJECT}`]: {
      key: PROJECT,
      name: 'Credit card default',
      description: '',
      created_by: 'lucia@nexus.example',
      created_at: NOW,
      role: 'owner',
      models: 1,
      evaluations: 14,
      is_sample: true,
    },
    [`/projects/${PROJECT}/pipeline-choices`]: CHOICES,
  };
  if (address in exact) return exact[address];
  const found = address.match(/^\/projects\/[^/]+\/pipelines\/([^/]+)(.*)$/);
  if (!found) return undefined;
  const [, key, rest] = found;
  const chosen = PIPELINES.pipelines.find((p) => p.key === key);
  if (!chosen) return undefined;
  const page = {
    [DAILY.key]: RUN_PAGE,
    [PRODUCTION.key]: PRODUCTION_PAGE,
    [BRANCHES.key]: BRANCH_PAGE,
  }[key] ?? { runs: [], more: false };
  if (rest === '') return { ...DETAIL, ...chosen };
  if (rest === '/runs') return page;
  if (rest === '/past-days') return PAST_PREVIEW;
  const [, number, , block, part] = rest.match(/^\/runs\/(\d+)(\/blocks\/([^/]+)(\/\w+)?)?$/) ?? [];
  const row = page.runs.find((r) => r.number === Number(number));
  if (!row) return undefined;
  const whole = runDetail(row, { pipeline: key });
  if (!block) return whole;
  if (part === '/log') return FAILED_LOG;
  if (part === '/table')
    return { columns: ['account_id', 'score'], rows: [['SMP-2609-000001', 0.0312]], total: 6000 };
  const index = INFO.findIndex((b) => b.id === block);
  const attempts = whole.blocks[index].attempts.length;
  const attempt = Number(new URLSearchParams(query).get('attempt')) || attempts;
  return {
    ...(row.state === 'failed' && index === 0 ? FAILED_BLOCK : GOOD_BLOCK),
    run: brief(row),
    info: INFO[index],
    block: whole.blocks[index],
    attempt,
  };
}

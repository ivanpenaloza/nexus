/** What the API says about pipelines. A pipeline is a Dag in Airflow, and a block is a task. */

export type RunState =
  | 'requested' // asked for in Nexus; Airflow does not have it yet
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'stopped'
  | 'missed'; // its time passed while the computer was off, or the pipeline paused

export type BlockState =
  | 'waiting'
  | 'queued'
  | 'running'
  | 'retrying'
  | 'succeeded'
  | 'failed'
  | 'stopped'
  | 'skipped' // a person marked it as skipped
  | 'not_run'; // an earlier block failed

/**
 * `past`: one of many past days asked for together. `sample`: came with the sample project.
 * `data`: Nexus started it, because a file arrived or a table that it reads changed.
 */
export type Trigger = 'schedule' | 'manual' | 'past' | 'sample' | 'data';
export type Mode = 'manual' | 'trial' | 'production';
/** `pausing`: it pauses when the run that is going ends. */
export type Wanted = 'on' | 'pausing' | 'paused';

/** `off`: this installation has no Airflow. */
export type EngineState = 'ok' | 'degraded' | 'down' | 'off';
export type EngineBrief = { state: EngineState; since: string | null; message: string };

export type MetricUnit = 'ratio' | 'percent' | 'number';
export type Metric = {
  name: string;
  label: string;
  value: number | string | null;
  unit: MetricUnit;
  at_least: number | null;
  at_most: number | null;
};

export type RunBrief = {
  /** 1, 2, 3... in each pipeline. */
  number: number;
  state: RunState;
  trigger: Trigger;
  /** The day the run is about, such as 2026-12-24. */
  as_of: string;
  /** When it should have started, or was asked for. */
  expected_at: string;
  started_at: string | null;
  finished_at: string | null;
  seconds: number | null;
  /** It ended after its time limit, or is still going after it. */
  is_late: boolean;
  blocks_done: number;
  blocks_total: number;
  /** The title of the block that is running. */
  current_block: string | null;
  failed_block: { id: string; title: string } | null;
  /** One sentence: why it failed. */
  problem: string | null;
  requested_by: string | null;
};

export type Pipeline = {
  project: string;
  project_name: string;
  /** What the person may do in that project. */
  role: 'owner' | 'editor' | 'viewer';
  key: string;
  name: string;
  description: string;
  model: string | null;
  model_name: string | null;
  model_version: number | null;
  mode: Mode;
  /** The version of the pipeline itself. Each change makes a new one. */
  version: number;
  engine_id: string;
  /** Five fields, as in "0 9 * * *"; null when it only runs by hand. */
  schedule: string | null;
  /** "Every day at 09:00", or "Only by hand". */
  schedule_text: string;
  /** What starts a pipeline that follows the data and has no time; null for the others. */
  starts_with: 'file' | 'tables' | 'person' | null;
  timezone: string;
  /** "09:30" */
  finish_by: string | null;
  wanted: Wanted;
  paused_by: string | null;
  paused_at: string | null;
  /** Whether Airflow has read it. */
  ready: 'waiting' | 'ready' | 'error';
  ready_problem: string | null;
  /** The next five times; empty when paused or without a schedule. */
  next_runs: string[];
  /** The middle of the last ten good runs. */
  usual_seconds: number | null;
  runs_total: number;
  first_day: string | null;
  last_run: RunBrief | null;
  /** The last 14 runs, oldest first. The last one can be running. */
  recent: RunBrief[];
  /** Why someone should look at it, in a few words. */
  needs_person: string | null;
};
export type Pipelines = { now: string; engine: EngineBrief; pipelines: Pipeline[] };

export type Field = {
  name: string;
  label: string;
  help: string;
  unit: string;
  /** Whether it can be changed for a single run. */
  per_run: boolean;
  /** `data` is shown as text and never edited here. */
  kind: 'number' | 'choice' | 'choices' | 'switch' | 'text' | 'data';
  options: (string | number)[];
  min: number | null;
  max: number | null;
  value: unknown;
};

export type Stage = 'data' | 'extract' | 'features' | 'train' | 'score' | 'evaluate' | 'check';
export type BlockInfo = {
  id: string;
  title: string;
  /** "extract.sample@1" */
  block: string;
  stage: Stage;
  /** What it does, in one or two sentences. */
  about: string;
  /** Column and row in the graph. Rows can be halves. */
  at: [number, number];
  /** Places it takes in the pool, 512 MB each. */
  places: number;
  timeout_minutes: number;
  usual_seconds: number | null;
  fields: Field[];
  /** The Python of the block. */
  code: string;
};
export type Connection = { from: string; to: string; output: string };

export type PipelineVersion = {
  number: number;
  engine_id: string;
  mode: Mode;
  model_version: number | null;
  schedule: string | null;
  schedule_text: string;
  finish_by: string | null;
  notes: string;
  created_by: string;
  created_at: string;
  retired_at: string | null;
  runs: number;
  /** What changed from the version before, one sentence each. */
  changes: string[];
};

export type PipelineDetail = Pipeline & {
  now: string;
  engine: EngineBrief;
  blocks: BlockInfo[];
  connections: Connection[];
  versions: PipelineVersion[];
  /** Numbers that are drawn run after run under the grid. */
  tracks: Omit<Metric, 'value'>[];
  tries: number;
  retry_minutes: number;
  /** The two files Airflow reads. */
  files: { name: string; content: string }[];
};

/** A cell of the grid. */
export type RunCell = {
  id: string;
  state: BlockState;
  /** How many tries it has had. */
  attempts: number;
  started_at: string | null;
  finished_at: string | null;
  seconds: number | null;
};
export type RunRow = RunBrief & {
  version: number;
  cells: RunCell[];
  /** Name of a track -> its value. */
  tracks: Record<string, number | null>;
};
export type RunPage = { runs: RunRow[]; more: boolean };

export type Attempt = {
  attempt: number;
  state: BlockState;
  started_at: string | null;
  finished_at: string | null;
  seconds: number | null;
  message: string | null;
};
export type RunBlock = {
  id: string;
  title: string;
  state: BlockState;
  attempts: Attempt[];
  started_at: string | null;
  finished_at: string | null;
  seconds: number | null;
  usual_seconds: number | null;
  /** When it will be tried again. */
  retry_at: string | null;
  metrics: Metric[];
  message: string | null;
};
export type RunAction = { at: string; user: string; text: string };
export type RunDetail = RunBrief & {
  pipeline: string;
  version: number;
  engine_id: string;
  engine_run_id: string | null;
  note: string;
  /** Settings changed for this run only: block -> setting -> value. */
  settings: Record<string, Record<string, unknown>>;
  blocks: RunBlock[];
  /** What people and the schedule did to it, oldest first. */
  actions: RunAction[];
  /** `again` starts tries in the same run; `again_as_new` can only make another run. */
  can: { stop: boolean; again: boolean; again_as_new: boolean; mark: boolean };
  evaluation: number | null;
};

export type Port = {
  name: string;
  /** For what it reads: the block it comes from. */
  from: { id: string; title: string } | null;
  kind: 'table' | 'model' | 'report';
  rows: number | null;
  bytes: number | null;
  columns: { name: string; type: string; missing: number }[];
  model_version: number | null;
  is_there: boolean;
};
export type BlockProblem = {
  /** `wrong`: data or a setting. `outside`: another system. `memory`, `bug`. */
  kind: 'wrong' | 'outside' | 'memory' | 'bug';
  message: string;
  detail: string | null;
  /** The setting with the limit that stopped it, and what was measured. */
  setting: string | null;
  measure: string | null;
  share: number | null;
  limit: number | null;
  rows: number | null;
  parts: { label: string; rows: number }[];
};
export type Rule = Metric & { met: boolean; step: string };
export type Compared = {
  name: string;
  label: string;
  value: number | null;
  baseline: number | null;
  unit: MetricUnit;
  higher_is_better: boolean | null;
};
export type BlockDetail = {
  run: RunBrief;
  info: BlockInfo;
  block: RunBlock;
  /** The try that everything below is about. */
  attempt: number;
  problem: BlockProblem | null;
  metrics: Metric[];
  inputs: Port[];
  outputs: Port[];
  /** With the values this run used; `changed` when they are only for this run. */
  settings: (Field & { changed: boolean })[];
  rules: Rule[];
  comparison: Compared[];
  comparison_with: string;
  evaluation: number | null;
};

export type LogLine = {
  at: string | null;
  level: 'INFO' | 'WARN' | 'ERROR';
  text: string;
  from: 'block' | 'engine';
};
export type BlockLog = { lines: LogLine[]; is_finished: boolean };
export type TablePreview = { columns: string[]; rows: (string | number | null)[][]; total: number };

/** One run on the calendar: one that happened, or one that will. */
export type ScheduleItem = {
  project: string;
  pipeline: string;
  at: string;
  state: RunState | 'planned';
  number: number | null;
  trigger: Trigger;
  /** The day the run is about. */
  as_of: string;
  started_at: string | null;
  finished_at: string | null;
  is_late: boolean;
  /** The moment it must have ended. */
  finish_by_at: string | null;
  problem: string | null;
};
export type Schedule = { now: string; items: ScheduleItem[] };

/** `empty`: only days without a run. `failed`: also days whose run failed. `all`: every day. */
export type PastWhich = 'empty' | 'failed' | 'all';
export type PastDays = { first: string; last: string; which: PastWhich };
export type PastPreview = {
  days: { day: string; will_run: boolean; has: { number: number; state: RunState } | null }[];
  count: number;
  seconds: number | null;
};
export type PastJob = PastDays & {
  id: number;
  project: string;
  pipeline: string;
  pipeline_name: string;
  state: 'running' | 'paused' | 'stopped' | 'finished';
  total: number;
  done: number;
  failed: number;
  created_by: string;
  created_at: string;
};

export type EnginePart = {
  name: 'scheduler' | 'reader' | 'api' | 'mlflow';
  state: 'ok' | 'down' | 'off';
  last_at: string | null;
  /** Oldest first; the last one is still going. */
  history: { state: 'ok' | 'down'; from: string }[];
};
export type EngineBlock = {
  /** Empty when it belongs to a project the person is not in. */
  project: string | null;
  pipeline: string | null;
  pipeline_name: string | null;
  run: number | null;
  block: string | null;
  title: string | null;
  state: BlockState;
  places: number;
  started_at: string | null;
  finished_at: string | null;
  usual_seconds: number | null;
};
export type Engine = EngineBrief & {
  now: string;
  version: string | null;
  checked_at: string | null;
  /** Airflow's own screen, when it can be reached from this computer. */
  screen: string | null;
  places: { total: number; used: number; mb: number };
  parts: EnginePart[];
  running: EngineBlock[];
  waiting: EngineBlock[];
  /** Blocks that ended in the last hours, for the drawing. */
  recent: EngineBlock[];
  pipelines: {
    project: string;
    project_name: string;
    key: string;
    name: string;
    version: number;
    engine_id: string;
    wanted: Wanted;
    in_engine: Wanted | 'missing';
    read_at: string | null;
    problem: string | null;
  }[];
  changes: { at: string; user: string; text: string }[];
};

/** What a new pipeline can be made of, in one project. */
export type PipelineChoices = {
  /** Models with a version whose file is in MLflow. Only sample projects have data for them. */
  models: {
    key: string;
    name: string;
    versions: { number: number; stage: string; has_file: boolean }[];
  }[];
  can_score: boolean;
  evaluations: { id: number; name: string; model_name: string; filename: string }[];
};
export type NewPipeline = {
  name: string;
  kind: 'score' | 'train' | 'repeat';
  model?: string;
  version?: number;
  baseline?: number;
  evaluation?: number;
  schedule: string | null;
  finish_by: string | null;
};
export type ScheduleCheck = { text: string; next_runs: string[] };

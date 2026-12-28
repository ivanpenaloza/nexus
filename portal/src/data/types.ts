/** What the API says about the data of a project. See api/nexus_api/tables.py. */

/** The levels of the medallion, and the training sets, which are not one of them. */
export type Level = 'bronze' | 'silver' | 'gold' | 'training';
export type TableKind = 'table' | 'shared' | 'training';
/** `paused`: it waits for someone to turn on its pipeline. */
export type TableState = 'empty' | 'moving' | 'paused' | 'ready' | 'stopped';
export type Split = 'train' | 'validation' | 'test';

export type Named = { key: string; name: string };

export type LevelBrief = {
  number: number;
  rows: number;
  bad_rows: number | null;
  at: string;
};

export type Table = {
  key: string;
  name: string;
  description: string;
  kind: TableKind;
  state: TableState;
  problem: string | null;
  /** The newest version in each level that the table has; null while there is none. */
  levels: Partial<Record<Level, LevelBrief | null>>;
  rows: number | null;
  days: [string, string] | null;
  /** The column that says what happened later. */
  outcome: string | null;
  sources: Named[];
  used_by: Named[];
  /** The versions in use that read this table. Without its features they stop scoring. */
  in_production: { model: string; version: number }[];
  pipeline: Named | null;
  /** The key of the model that learns from it, for a training set. */
  model: string | null;
  created_by: string;
  created_at: string;
};

export type Tables = {
  buckets: Record<'bronze' | 'silver' | 'gold' | 'ml', string>;
  tables: Table[];
};

export type ColumnKind = 'id' | 'whole' | 'number' | 'text' | 'day' | 'yes_no' | 'personal';

export type ColumnRule = {
  name: string;
  kind: ColumnKind;
  required: boolean;
  least: number | null;
  most: number | null;
  day_first: boolean;
};

export type Rules = {
  columns: ColumnRule[];
  key: string[];
  day: string | null;
  known_after: number;
  outcome: string | null;
  adds: boolean;
  most_bad: number;
};

/** What `POST /datasets/look` answers: rules to begin with, still incomplete. */
export type FirstIdea = Pick<Rules, 'key' | 'day' | 'outcome'> & {
  columns: (Pick<ColumnRule, 'name' | 'kind' | 'required' | 'day_first'> & Partial<ColumnRule>)[];
};

export type Quarantine = {
  rows: number;
  of: number;
  share: number;
  reasons: { reason: string; rows: number }[];
  address?: string;
};

export type Part = { rows: number; customers: number; days: [string, string]; outcome: number };

export type VersionDetail = {
  filename?: string;
  arrived?: string;
  days?: [string, string];
  quarantine?: Quarantine;
  parts?: Record<Split, Part>;
  /** Days between the last one to learn from and the first one of the test. */
  gap?: number;
  unused?: number;
  found?: { table: string; share: number }[];
};

export type TableVersion = {
  layer: Level;
  number: number;
  is_current: boolean;
  state: 'ready' | 'moving' | 'stopped';
  problem: string | null;
  address: string;
  fingerprint: string;
  bytes: number;
  rows: number;
  columns: { name: string; type: string; missing: number }[];
  sources: { key: string; name: string; layer: Level; number: number }[];
  same_rules: boolean;
  detail: VersionDetail;
  run: { pipeline: string; number: number; state: string } | null;
  created_by: string;
  created_at: string;
};

export type TableDetail = Table & {
  rules: Rules | null;
  /** How it is made, when it is not uploaded. */
  settings: Record<string, unknown> | null;
  versions: TableVersion[];
};

export type Records = {
  columns: string[];
  rows: (string | number | boolean | null)[][];
  total: number;
};

export type SharedTableIn = {
  name: string;
  description: string;
  base: string;
  columns: string[];
  tables: { table: string; columns: string[]; within: number | null }[];
  least_found: number;
};

export type TrainingSetIn = {
  model: string;
  features: string;
  outcomes: string;
  test_share: number;
  test_customers: number;
  validation_share: number;
  most_without: number;
};

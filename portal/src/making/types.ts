/** Making models: the files, the trainings, the versions and production. See api/nexus_api/making. */

import type { Stage } from '../api/types';
import type { TrainingSetIn } from '../data/types';

// The files of a model --------------------------------------------------------------

export type CodeFile = { path: string; text: string; version: number };

export type TrainingSetUsed = {
  /** The key of its table, for its page: /p/PROJECT/data/KEY */
  table: string;
  number: number;
  rows: Record<'train' | 'validation' | 'test', number>;
  days: Record<'train' | 'validation' | 'test', [string, string]>;
  /** The table of gold with the features, and its version. */
  features: { key: string; name: string; number: number };
};

/** The kinds that Nexus writes the first code of. */
export type ModelKind = 'trees' | 'network' | 'pytorch';

/** How the files of a model are, without their text. */
export type FilesState = {
  /** False until someone creates the files of this model. */
  exists: boolean;
  /** What nexus.yaml says to train; `other` is a file that the person wrote. */
  kind: ModelKind | 'other';
  /** The file that nexus.yaml trains with. */
  train_file: string | null;
  /** Why it cannot train now, in words for the person; null when it can. */
  why_not: string | null;
  /** The libraries that the code can use, as "xgboost-cpu 3.5.0". */
  libraries: string[];
  /** Whether this Nexus has VS Code in the browser. */
  has_vscode: boolean;
};

export type Workspace = FilesState & {
  files: CodeFile[];
  folders: string[];
  training_set: TrainingSetUsed | null;
  /** What was there before the last change that took something away. `restore` brings it back. */
  undo: string | null;
};

/** How the browser goes into VS Code: it sends these fields, as a form, to this address. */
/** What VS Code had not saved when it lost its server. `seen` is when it last read the file. */
export type Unsaved = { path: string; text: string; seen: number };

export type VsCodeEntrance = { address: string; fields: Record<string, string> };

// Trainings ---------------------------------------------------------------------

export type TrainingState = 'waiting' | 'checking' | 'training' | 'finished' | 'failed' | 'stopped';

export type CodeCheck = {
  /** "It runs", "No passwords inside", "Libraries are fixed"... */
  name: string;
  state: 'waiting' | 'running' | 'passed' | 'failed';
  /** The file, the reason and how to correct it, when it failed. */
  why: string | null;
};

export type Training = {
  /** For addresses. A number for those of the editor, the id of the run for the others. */
  key: string;
  name: string; // "Run 46"
  /** Made in the editor, or recorded in MLflow by something else. */
  source: 'editor' | 'record';
  state: TrainingState;
  kind: string; // "Trees", "Neural network", "PyTorch network"
  what: string; // "Trees, depth 3"
  /** The run in MLflow, once it is there. */
  run_id: string | null;
  started_at: string | null;
  seconds: number | null;
  by: string | null;
  settings: Record<string, number | string>;
  /** On validation data, and on training data: "auc", "logloss". Empty while it has none. */
  validation: Record<string, number>;
  training: Record<string, number>;
  version: number | null;
  problem: string | null;
  /** Why no version can be made from it, or null when one can. */
  no_version: string | null;
  // An API from before the long trainings does not send these four.
  /** It runs on its own machine, also at night and at weekends. */
  long?: boolean;
  /** When its progress was last saved. */
  saved_at?: string | null;
  /** How many times it went on after an interruption. */
  resumed?: number;
  /** While it waits: for its machine to turn on, or for other trainings that go first. */
  waits_for?: 'machine' | 'turn' | null;
};

export type Trainings = {
  trainings: Training[]; // newest first
  /** The settings worth a column: those that are not the same in every training. */
  settings: string[];
  /** False when MLflow does not answer: only those of the editor are here then. */
  record_answers: boolean;
  /** Whether this Nexus has a machine for long trainings. */
  long?: { offered: boolean };
};

export type Point = {
  step: number;
  val_auc: number;
  train_auc: number;
  val_logloss: number;
  train_logloss: number;
};

export type MakingStep = { name: string; state: 'waiting' | 'running' | 'done' | 'failed' };
export type MeasuredKpi = {
  name: string;
  label: string;
  value: number | null;
  unit: 'ratio' | 'number' | 'percent';
  /** "at least 75.0%"; null when it has no limit. */
  limit: string | null;
  passed: boolean | null;
};

export type Making = {
  state: 'running' | 'done' | 'failed';
  steps: MakingStep[];
  /** On the test records, which the code never sees. */
  results: MeasuredKpi[];
  version: number | null;
  evaluation: number | null;
  problem: string | null;
};

export type TrainingDetail = Training & {
  checks: CodeCheck[];
  /** The terminal. Empty for people who can only look. */
  log: string[];
  points: Point[];
  /** "Round" for trees, "Epoch" for a network. */
  unit: string;
  most_steps: number | null;
  best_step: number | null;
  training_set: TrainingSetUsed | null;
  making: Making | null;
};

// Production ---------------------------------------------------------------------

export type ProductionVersion = {
  version: number;
  stage: Stage;
  notes: string;
  made_in_editor: boolean;
  /** The first and last day it learned from, and with how many rows; null when nobody wrote it. */
  learned: { days: [string, string]; rows: number; features: number } | null;
  /** The newest evaluation, on test data. */
  evaluation: { id: number; name: string; rows: number; kpis: MeasuredKpi[] } | null;
  /** Someone asks an owner to put it in production. */
  asked: { by: string; of: string; at: string } | null;
};

export type ScoredMonth = { month: string; auc: number; rows: number; evaluation: number };

export type FeatureShift = {
  version: number;
  /** From this on, look at the feature. */
  limit: number;
  features: { name: string; shift: number }[]; // the largest first
  trained_rows: number;
  trained_days: [string, string];
  new_rows: number;
  new_day: string;
};

export type Scoring = {
  id: number;
  version: number;
  state: 'waiting' | 'running' | 'finished' | 'failed';
  /** The day of the features that were scored. */
  day: string | null;
  rows: number | null;
  average: number | null;
  /** The folder of the scores in gold. */
  address: string | null;
  by: string;
  created_at: string;
  problem: string | null;
};

export type Production = {
  /** The version in production; null while there is none. */
  live: number | null;
  versions: ProductionVersion[]; // newest first, without the retired ones that never had records
  /** The AUC of each version in each month, on test data. */
  months: { version: number; points: ScoredMonth[] }[];
  /** The least AUC accepted, when the evaluations have that limit. */
  auc_limit: number | null;
  /** For the version asked for; null with the reason beside it. */
  shift: FeatureShift | null;
  no_shift: string | null;
  scorings: Scoring[]; // newest first
  /** The version whose customers can be scored here: the one in production, or the newest that can. */
  can_score: number | null;
  no_score: string | null;
  /** Nexus scores every customer with the live version when new features arrive. */
  scores_by_itself: boolean;
  /** Why Nexus no longer scores with the version in production, when it did. */
  stopped: string | null;
  /** A pipeline that scores every day, for versions that were not made in the editor. */
  pipeline: { key: string; name: string } | null;
};

export type CustomerScore = {
  customer: string;
  version: number;
  probability: number;
  day: string;
  seconds: number;
};

// The whole system ------------------------------------------------------------------

export type System = {
  data: { tables: number; ready: number; stopped: number; newest_file: string | null };
  features: { tables: { key: string; name: string; version: number | null; features: number }[] };
  models: {
    key: string;
    name: string;
    trainings: number;
    running: number;
    versions: number;
    training_set: { table: string; number: number } | null;
    live: number | null;
    last_scoring: Scoring | null;
    evaluations: number;
  }[];
};

/** Other sources or features for a table of gold, and the training set that follows. */
export type SharedTableChange = {
  base: string;
  columns: string[];
  tables: { table: string; columns: string[]; within: number | null }[];
  least_found: number;
  /** Prepared as soon as the table is ready, also when the person closes the page. */
  then_prepare: TrainingSetIn | null;
};

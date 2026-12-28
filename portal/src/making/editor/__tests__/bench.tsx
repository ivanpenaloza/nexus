import { render } from '@testing-library/react';
import { vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { App } from '../../../app';
import { forgetKeepers } from '../keeper';

import type { Training, TrainingDetail, Workspace } from '../../types';

export const PROJECT = 'cards';
export const MODEL = 'card-default';
const at = `/api/projects/${PROJECT}`;
const of = `${at}/models/${MODEL}`;
export const PAGE = `/p/${PROJECT}/models/${MODEL}`;

export const TREES = 'def train(data, settings, track):\n    return 1\n';

export const WORKSPACE: Workspace = {
  exists: true,
  files: [
    { path: 'README.md', text: '# Card default\n', version: 1 },
    { path: 'nexus.yaml', text: 'model: card-default\n', version: 1 },
    { path: 'training/network.py', text: '# network\n', version: 1 },
    { path: 'training/trees.py', text: TREES, version: 1 },
  ],
  folders: ['data', 'training'],
  kind: 'trees',
  train_file: 'training/trees.py',
  training_set: {
    table: 'training-card-default',
    number: 3,
    rows: { train: 4800, validation: 1200, test: 24000 },
    days: {
      train: ['2026-01-01', '2026-05-31'],
      validation: ['2026-01-01', '2026-05-31'],
      test: ['2026-06-01', '2026-08-31'],
    },
    features: { key: 'card-features', name: 'Card features', number: 3 },
  },
  why_not: null,
  libraries: ['xgboost-cpu 3.5.0', 'scikit-learn 1.10.0'],
  undo: null,
  has_vscode: false,
};

export const RUN: TrainingDetail = {
  key: '45',
  name: 'Run 45',
  source: 'editor',
  state: 'finished',
  kind: 'Trees',
  what: 'Trees, depth 3',
  run_id: 'abc',
  started_at: '2026-12-20T15:00:00Z',
  seconds: 12,
  by: 'lucia',
  settings: { max_depth: 3, eta: 0.064 },
  validation: { auc: 0.816, logloss: 0.267 },
  training: { auc: 0.84, logloss: 0.25 },
  version: null,
  problem: null,
  no_version: null,
  checks: [
    { name: 'It runs', state: 'passed', why: null },
    { name: 'No passwords inside', state: 'passed', why: null },
  ],
  log: ['round   0   AUC 73.6% on validation data'],
  points: [
    { step: 0, val_auc: 0.736, train_auc: 0.74, val_logloss: 0.6, train_logloss: 0.6 },
    { step: 178, val_auc: 0.816, train_auc: 0.84, val_logloss: 0.267, train_logloss: 0.25 },
  ],
  unit: 'Round',
  most_steps: 400,
  best_step: 158,
  training_set: WORKSPACE.training_set,
  making: null,
};

export const NETWORK: TrainingDetail = {
  ...RUN,
  key: '44',
  name: 'Run 44',
  kind: 'Neural network',
  what: 'Neural network, 32 and 16',
  settings: { layers: '32, 16', learning_rate: 0.001 },
  validation: { auc: 0.804, logloss: 0.274 },
  unit: 'Epoch',
};

export const OLD: Training = {
  ...RUN,
  key: 'f00',
  name: 'Run 3',
  source: 'record',
  settings: { max_depth: 5, eta: 0.02 },
  validation: { auc: 0.81 },
  no_version: 'Only trainings of the editor can be a version.',
};

/** A long training that lost its machine once, and learns again. */
export const LONG: TrainingDetail = {
  ...RUN,
  key: '46',
  name: 'Run 46',
  state: 'training',
  kind: 'PyTorch network',
  what: 'PyTorch network, 64 and 32',
  settings: { layers: '64, 32', learning_rate: 0.001 },
  validation: {},
  training: {},
  unit: 'Epoch',
  best_step: null,
  ...{ long: true, saved_at: '2026-12-28T02:00:00Z', resumed: 1, waits_for: null },
};

type Sent = { method: string; path: string; body: Record<string, unknown> | undefined };
type Reply = { status?: number; body: unknown };
type Answer = Reply | ((body: Record<string, unknown> | undefined) => Reply);

/** Opens a page with an API that remembers the files. */
export function openPage(
  address: string,
  options: {
    role?: string;
    workspace?: Partial<Workspace>;
    trainings?: TrainingDetail[];
    others?: Training[];
    /** Whether there is a machine for long trainings. Without it, the API is an older one. */
    offersLong?: boolean;
    answers?: Record<string, Answer>;
  } = {}
) {
  const sent: Sent[] = [];
  let workspace = { ...WORKSPACE, ...options.workspace };
  const trainings = options.trainings ?? [RUN, NETWORK];
  const email = 'lucia@nexus.example';
  const about = { description: '', created_by: email, created_at: '2026-12-01T00:00:00Z' };
  const project = {
    ...{ key: PROJECT, name: 'Cards', role: options.role ?? 'editor', ...about },
    ...{ models: 1, evaluations: 0, is_sample: true },
  };
  const model = { key: MODEL, name: 'Card default', model_type: 'binary', versions: [], ...about };

  const change = (next: Partial<Workspace>): Reply => {
    workspace = { ...workspace, ...next };
    return { body: workspace };
  };
  const usual: Record<string, Answer> = {
    'GET /api/accounts/session': { body: { email } },
    'GET /api/health': { body: { status: 'ok', environment: 'local' } },
    'GET /api/shares': { body: [] },
    'GET /api/catalog': { body: [] },
    [`GET ${at}`]: { body: project },
    [`GET ${at}/models`]: { body: [model] },
    [`GET ${of}`]: { body: model },
    [`GET ${of}/runs`]: { body: { connected: true, runs: [] } },
    [`GET ${at}/members`]: {
      body: [
        { email, role: options.role ?? 'editor' },
        { email: 'raul@nexus.example', role: 'owner' },
      ],
    },
    [`GET ${of}/workspace`]: () => ({ body: workspace }),
    [`GET ${of}/workspace/state`]: () => {
      const { exists, kind, train_file, why_not, libraries, has_vscode } = workspace;
      return { body: { exists, kind, train_file, why_not, libraries, has_vscode } };
    },
    [`GET ${of}/trainings`]: {
      body: {
        trainings: [...trainings, ...(options.others ?? [])],
        settings: ['max_depth', 'eta', 'layers'],
        record_answers: true,
        ...(options.offersLong !== undefined && { long: { offered: options.offersLong } }),
      },
    },
    ...Object.fromEntries(trainings.map((t) => [`GET ${of}/trainings/${t.key}`, { body: t }])),
    [`PUT ${of}/workspace/file`]: (body) => {
      const { path, text, version } = body as { path: string; text: string; version: number };
      const file = { path, text, version: (version ?? 0) + 1 };
      change({ files: [...workspace.files.filter((f) => f.path !== path), file] });
      const { kind, train_file, why_not } = workspace;
      return { body: { path, version: file.version, kind, train_file, why_not } };
    },
    [`POST ${of}/workspace/remove`]: (body) =>
      change({
        files: workspace.files.filter((f) => f.path !== body?.path),
        undo: 'before-this',
      }),
    [`POST ${of}/workspace/restore`]: () => change({ files: WORKSPACE.files, undo: null }),
    [`POST ${of}/workspace/move`]: (body) =>
      change({
        files: workspace.files.map((f) =>
          f.path === body?.path ? { ...f, path: String(body.to) } : f
        ),
      }),
    [`POST ${of}/workspace/kind`]: (body) =>
      change({
        kind: body?.kind as Workspace['kind'],
        train_file: body?.kind === 'network' ? 'training/network.py' : 'training/trees.py',
      }),
  };
  const answers = { ...usual, ...options.answers };

  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const text = init?.body;
      const body = typeof text === 'string' ? (JSON.parse(text) as Sent['body']) : undefined;
      if (method !== 'GET') sent.push({ method, path, body });
      const answer = answers[`${method} ${path}`] ?? {
        status: 404,
        body: { detail: { error: 'not-found', message: `Nothing at ${method} ${path}.` } },
      };
      const reply = typeof answer === 'function' ? answer(body) : answer;
      const { status = 200 } = reply;
      return Promise.resolve({
        status,
        ok: status < 300,
        json: () => Promise.resolve(structuredClone(reply.body)),
      });
    })
  );
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email, token: 'session-token' })
  );
  window.history.pushState({}, '', address);
  render(<App />);
  return { sent, change };
}

export function closePage() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  forgetKeepers();
  window.localStorage.clear();
  window.history.pushState({}, '', '/');
}

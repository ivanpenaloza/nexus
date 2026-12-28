import { render } from '@testing-library/react';
import { vi } from 'vitest';

import { App } from '../../app';
import {
  ACCOUNTS_DETAIL,
  BUREAU,
  EMPTY,
  FEATURES_DETAIL,
  OUTCOMES,
  PROJECT,
  RULES,
  TABLES,
  TRAINING_DETAIL,
} from './samples';

export type Sent = { method: string; path: string; body: unknown; file?: File };
/** An answer other than the usual one: its body, or what the API refuses. */
export type Answer = { status?: number; body: unknown };

const at = `/api/projects/${PROJECT}`;
const model = {
  key: 'card-default',
  name: 'Card default',
  model_type: 'binary',
  description: '',
  versions: [],
  created_by: 'lucia@nexus.example',
  created_at: '2026-12-24T15:00:00Z',
};

const USUAL: Record<string, unknown> = {
  'GET /api/accounts/session': { email: 'lucia@nexus.example' },
  'GET /api/health': { status: 'ok', environment: 'local' },
  'GET /api/shares': [],
  'GET /api/catalog': [],
  [`GET ${at}/models`]: [model],
  [`GET ${at}/datasets`]: TABLES,
  [`GET ${at}/datasets/card-accounts`]: ACCOUNTS_DETAIL,
  [`GET ${at}/datasets/card-features`]: FEATURES_DETAIL,
  [`GET ${at}/datasets/training-card-default`]: TRAINING_DETAIL,
  [`GET ${at}/datasets/bureau`]: { ...BUREAU, rules: RULES, settings: null, versions: [] },
  [`GET ${at}/datasets/outcomes`]: { ...OUTCOMES, rules: RULES, settings: null, versions: [] },
  [`GET ${at}/datasets/branches`]: {
    ...EMPTY,
    rules: { ...RULES, day: null },
    settings: null,
    versions: [],
  },
};

/** Opens an address of the portal with a fake API, and gives back what was sent to it. */
export function open(
  address: string,
  { role = 'editor', answers = {} }: { role?: string; answers?: Record<string, Answer> } = {}
): Sent[] {
  const sent: Sent[] = [];
  const project = {
    ...{ key: PROJECT, name: 'Cards', description: '', role, models: 1, evaluations: 0 },
    ...{ is_sample: true, created_by: model.created_by, created_at: model.created_at },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const key = `${method} ${path}`;
      if (method !== 'GET') {
        const { body } = init ?? {};
        const file = body instanceof FormData ? (body.get('file') as File) : undefined;
        const json = typeof body === 'string' ? (JSON.parse(body) as unknown) : undefined;
        sent.push({ method, path, body: json, file });
      }
      const usual = { [at]: project, '/api/projects': [project] }[path] ?? USUAL[key];
      const { status = usual === undefined && !answers[key] ? 404 : 200, body } = answers[key] ?? {
        body: usual ?? { detail: { error: 'not-found', message: `Nothing at ${key}.` } },
      };
      return Promise.resolve({ status, ok: status < 300, json: () => Promise.resolve(body) });
    })
  );
  window.history.pushState({}, '', address);
  render(<App />);
  return sent;
}

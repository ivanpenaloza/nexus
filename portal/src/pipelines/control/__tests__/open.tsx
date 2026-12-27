import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../../access/constants';
import { App } from '../../../app';
import { answer, NOW, PROJECT } from '../../__tests__/samples';

type Sent = { key: string; body: unknown };
/** Another answer for some addresses; undefined keeps the one of the samples. */
type Change = (path: string, method: string, usual: unknown) => unknown;

/** Opens a screen of a sample pipeline, and collects what it asks the API to do. */
export function open(address: string, change?: Change): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method !== 'GET') {
        const key = `${method} ${url.split('/pipelines/')[1]}`;
        sent.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      }
      const usual = answer(url);
      const body = change?.(url, method, usual) ?? usual;
      if (body === undefined) return Promise.reject(new Error(`unexpected call: ${method} ${url}`));
      return Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(body) });
    })
  );
  window.history.pushState({}, '', `/p/${PROJECT}/pipelines/${address}`);
  render(<App />);
  return sent;
}

/** The story of the samples happens at a fixed moment. */
export function setUpStory() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
    window.localStorage.setItem(
      ACCESS_SESSION_STORAGE_KEY,
      JSON.stringify({ email: 'lucia@nexus.example', token: 'session-token' })
    );
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });
}

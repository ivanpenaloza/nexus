import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient, readEvents } from '../client';

afterEach(() => vi.unstubAllGlobals());

const bytes = new TextEncoder();

/** A response whose body arrives in the pieces given. */
function answers(pieces: Uint8Array[]) {
  const body = new ReadableStream<Uint8Array>({
    start(control) {
      pieces.forEach((piece) => control.enqueue(piece));
      control.close();
    },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ ok: true, status: 200, body }))
  );
}

describe('an answer that arrives in parts', () => {
  it('gives each event once, wherever the network cut it', async () => {
    const whole = bytes.encode(
      'data: {"text":"Versión 3 — 47.4%"}\n\n: still working\n\ndata: {"text":"fin"}\n\n'
    );
    for (const size of [1, 7, 23, whole.length]) {
      const pieces = [];
      for (let i = 0; i < whole.length; i += size) pieces.push(whole.slice(i, i + size));
      answers(pieces);
      const heard: unknown[] = [];
      await createApiClient('token', vi.fn()).stream(
        '/x',
        {},
        {
          signal: new AbortController().signal,
          onEvent: (event) => heard.push(event),
        }
      );
      expect(heard).toEqual([{ text: 'Versión 3 — 47.4%' }, { text: 'fin' }]);
    }
  });

  it('keeps an unfinished event for the next piece', () => {
    expect(readEvents('data: {"a":1}\n\ndata: {"b"')).toEqual({
      events: [{ a: 1 }],
      left: 'data: {"b"',
    });
  });

  it('ends quietly when the person stops it, and says so when Nexus fails', async () => {
    const client = createApiClient('token', vi.fn());
    const control = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        control.abort();
        return Promise.reject(new DOMException('', 'AbortError'));
      })
    );
    const options = { signal: control.signal, onEvent: vi.fn() };
    await expect(client.stream('/x', {}, options)).resolves.toBeUndefined();

    const going = { signal: new AbortController().signal, onEvent: vi.fn() };
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no network')));
    await expect(client.stream('/x', {}, going)).rejects.toMatchObject({ code: 'unavailable' });
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 409,
          json: () => Promise.resolve({ detail: { error: 'still-answering', message: 'Wait.' } }),
        })
      )
    );
    await expect(client.stream('/x', {}, going)).rejects.toMatchObject({
      code: 'still-answering',
      message: 'Wait.',
    });
  });
});

it('says who is calling in the first message of a line, never in its address', () => {
  const sent: string[] = [];
  const opened: string[] = [];
  class Line {
    constructor(address: URL) {
      opened.push(String(address));
    }
    addEventListener(_: string, run: () => void) {
      run();
    }
    send(text: string) {
      sent.push(text);
    }
  }
  vi.stubGlobal('WebSocket', Line);
  createApiClient('secret-token', vi.fn()).open('/assistant/speech');
  expect(sent).toEqual(['{"token":"secret-token"}']);
  expect(opened[0]).toMatch(/^ws:.*\/api\/assistant\/speech$/);
  expect(opened[0]).not.toContain('secret');
});

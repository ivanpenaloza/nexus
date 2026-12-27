/** An answer from the API that is not a success, in words meant for the person. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export type ApiClient = {
  get<T>(path: string): Promise<T>;
  send<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>;
  upload<T>(path: string, file: File): Promise<T>;
  /**
   * Sends a body and hears the answer in parts, while it is written. It ends when the
   * answer does; `signal` stops it, and then it ends without an error.
   */
  stream<T>(
    path: string,
    body: unknown,
    options: { signal: AbortSignal; onEvent: (event: T) => void }
  ): Promise<void>;
  /** A two-way line with the API. Its first message says who is calling. */
  open(path: string): WebSocket;
};

type Problem = { detail?: { error?: string; message?: string } | { msg?: string }[] | string };

function describe(status: number, problem: Problem): ApiError {
  const detail = problem.detail;
  if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
    return new ApiError(status, detail.error ?? 'error', detail.message ?? 'Something went wrong.');
  }
  if (Array.isArray(detail) && detail[0]?.msg) {
    return new ApiError(status, 'invalid', detail[0].msg);
  }
  return new ApiError(status, 'error', 'Something went wrong. Try again in a moment.');
}

const UNREACHABLE = 'Nexus could not be reached. Try again in a moment.';

/** The complete events in a piece of a stream, and what is left for the next piece. */
export function readEvents(text: string): { events: unknown[]; left: string } {
  const parts = text.split('\n\n');
  const left = parts.pop() ?? '';
  const events = parts
    .filter((part) => part.startsWith('data: ')) // the others are only signs of life
    .map((part) => JSON.parse(part.slice('data: '.length)) as unknown);
  return { events, left };
}

/** The response, once it is known that the API did what was asked. */
export async function reachApi(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, 'unavailable', UNREACHABLE);
  }
  if (!response.ok) {
    throw describe(response.status, (await response.json().catch(() => ({}))) as Problem);
  }
  return response;
}

/**
 * Calls the Nexus API as the signed-in person. `onSessionEnded` runs when the API
 * says the session is over, so the app can return to the log in screen.
 */
export function createApiClient(token: string, onSessionEnded: () => void): ApiClient {
  async function reach(path: string, init: RequestInit): Promise<Response> {
    const headers = { ...init.headers, Authorization: `Bearer ${token}` };
    try {
      return await reachApi(path, { ...init, headers });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionEnded();
      throw error;
    }
  }

  async function call<T>(path: string, init: RequestInit): Promise<T> {
    const response = await reach(path, init);
    if (response.status === 204) return undefined as T;
    return (await response.json().catch(() => ({}))) as T;
  }

  return {
    get: (path) => call(path, { method: 'GET' }),
    send: (method, path, body) =>
      call(path, {
        method,
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    upload: (path, file) => {
      const form = new FormData();
      form.append('file', file);
      return call(path, { method: 'POST', body: form });
    },
    stream: async (path, body, { signal, onEvent }) => {
      try {
        const response = await reach(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        });
        const reader = response.body?.getReader();
        if (!reader) return;
        const letters = new TextDecoder();
        let rest = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done || signal.aborted) return;
          const { events, left } = readEvents(rest + letters.decode(value, { stream: true }));
          rest = left;
          for (const event of events) onEvent(event as Parameters<typeof onEvent>[0]);
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiError) throw error;
        throw new ApiError(0, 'unavailable', UNREACHABLE);
      }
    },
    open: (path) => {
      const address = new URL(`/api${path}`, window.location.href);
      address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(address);
      // A browser cannot send the session in a header here, and addresses end in logs.
      socket.addEventListener('open', () => socket.send(JSON.stringify({ token })));
      return socket;
    },
  };
}

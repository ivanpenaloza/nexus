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

/**
 * Calls the Nexus API as the signed-in person. `onSessionEnded` runs when the API
 * says the session is over, so the app can return to the log in screen.
 */
export function createApiClient(token: string, onSessionEnded: () => void): ApiClient {
  async function call<T>(path: string, init: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`/api${path}`, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
      });
    } catch {
      throw new ApiError(0, 'unavailable', 'Nexus could not be reached. Try again in a moment.');
    }
    if (response.status === 401) onSessionEnded();
    if (response.status === 204) return undefined as T;
    const body: unknown = await response.json().catch(() => ({}));
    if (!response.ok) throw describe(response.status, body as Problem);
    return body as T;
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
  };
}

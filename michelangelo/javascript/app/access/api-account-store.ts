import type { AccessFailure, AccessResult, AccountStore } from './types';

const ACCOUNTS_PATH = 'michelangelo.api.accounts';
const KNOWN_FAILURES: readonly AccessFailure[] = [
  'user-taken',
  'wrong-credentials',
  'invalid-user',
  'invalid-password',
];

/**
 * Accounts kept by the API server in its database (see go/accounts). To move to single
 * sign-on, write another AccountStore that starts the identity provider's sign-in and pass
 * it to the app in place of this one; the access screen needs no other change.
 */
export function createApiAccountStore(getApiBaseUrl: () => Promise<string>): AccountStore {
  async function post(method: string, body: Record<string, string>): Promise<Response> {
    const baseUrl = (await getApiBaseUrl()).replace(/\/+$/, '');
    return fetch(`${baseUrl}/${ACCOUNTS_PATH}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function open(method: string, user: string, password: string): Promise<AccessResult> {
    let reply: { user?: string; token?: string; error?: string };
    try {
      const response = await post(method, { user, password });
      // cast: response.json() returns any; the fields are checked below
      reply = (await response.json()) as typeof reply;
    } catch {
      return { ok: false, reason: 'unavailable' };
    }
    if (reply.user && reply.token) return { ok: true, user: reply.user, token: reply.token };
    const reason = KNOWN_FAILURES.find((failure) => failure === reply.error);
    return { ok: false, reason: reason ?? 'unavailable' };
  }

  return {
    signUp: (user, password) => open('SignUp', user, password),
    logIn: (user, password) => open('LogIn', user, password),

    async isSessionEnded(token) {
      try {
        // Only a clear "no" ends the session, so a network blip does not sign anyone out.
        return (await post('GetSession', { token })).status === 401;
      } catch {
        return false;
      }
    },

    async logOut(token) {
      try {
        await post('LogOut', { token });
      } catch {
        // The session expires by itself; signing out locally must still work offline.
      }
    },
  };
}

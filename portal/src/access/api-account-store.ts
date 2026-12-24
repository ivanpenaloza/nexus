import type { AccessFailure, AccessResult, AccountStore } from './types';

const KNOWN_FAILURES: readonly AccessFailure[] = [
  'user-taken',
  'wrong-credentials',
  'invalid-user',
  'invalid-password',
];

type Reply = { user?: string; token?: string; detail?: { error?: string } };

/**
 * Accounts kept by the Nexus API in its database. To move to single sign-on, write
 * another AccountStore that starts the identity provider's sign-in and pass it to the
 * app in place of this one; the access screen needs no other change.
 */
export function createApiAccountStore(basePath = '/api/accounts'): AccountStore {
  async function open(path: string, user: string, password: string): Promise<AccessResult> {
    let reply: Reply;
    try {
      const response = await fetch(`${basePath}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user, password }),
      });
      reply = (await response.json()) as Reply;
    } catch {
      return { ok: false, reason: 'unavailable' };
    }
    if (reply.user && reply.token) return { ok: true, user: reply.user, token: reply.token };
    const reason = KNOWN_FAILURES.find((failure) => failure === reply.detail?.error);
    return { ok: false, reason: reason ?? 'unavailable' };
  }

  const authorised = (token: string) => ({ Authorization: `Bearer ${token}` });

  return {
    signUp: (user, password) => open('sign-up', user, password),
    logIn: (user, password) => open('log-in', user, password),

    async isSessionEnded(token) {
      try {
        // Only a clear "no" ends the session, so a network blip does not sign anyone out.
        const response = await fetch(`${basePath}/session`, { headers: authorised(token) });
        return response.status === 401;
      } catch {
        return false;
      }
    },

    async logOut(token) {
      try {
        await fetch(`${basePath}/log-out`, { method: 'POST', headers: authorised(token) });
      } catch {
        // The session expires by itself; signing out locally must still work offline.
      }
    },
  };
}

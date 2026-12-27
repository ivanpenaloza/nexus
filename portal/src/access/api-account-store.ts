import { UNREACHABLE } from './constants';

import type { AccessResult, AccountStore } from './types';

type Reply = {
  email?: string;
  token?: string;
  code_sent?: boolean;
  detail?: { message?: string };
};

/**
 * Accounts kept by the Nexus API in its database. To move to single sign-on, write
 * another AccountStore that starts the identity provider's sign-in and pass it to the
 * app in place of this one; the access screen needs no other change.
 */
export function createApiAccountStore(basePath = '/api/accounts'): AccountStore {
  async function ask(path: string, body: Record<string, string>): Promise<AccessResult> {
    let reply: Reply;
    try {
      const response = await fetch(`${basePath}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      reply = (await response.json()) as Reply;
    } catch {
      return { state: 'refused', message: UNREACHABLE };
    }
    if (reply.email && reply.token) {
      return { state: 'signed-in', email: reply.email, token: reply.token };
    }
    if (reply.code_sent) return { state: 'code-sent' };
    return { state: 'refused', message: reply.detail?.message ?? UNREACHABLE };
  }

  const authorised = (token: string) => ({ Authorization: `Bearer ${token}` });

  return {
    signUp: (email, password) => ask('sign-up', { email, password }),
    confirm: (email, password, code) => ask('confirm', { email, password, code }),
    logIn: (email, password) => ask('log-in', { email, password }),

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

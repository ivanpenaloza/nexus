import { ACCESS_ACCOUNTS_STORAGE_KEY } from './constants';

import type { AccessResult, AccountStore, StoredAccount } from './types';

const PBKDF2_ITERATIONS = 210_000;

/**
 * Proof-of-concept account store: accounts live in this browser's storage only, so an
 * account made on one computer does not exist on another, and anyone with access to the
 * browser profile can remove it. It keeps a salted PBKDF2 hash, never the password.
 * A real deployment replaces this with its identity provider behind the same interface.
 */
export function createBrowserAccountStore(storage: Storage = window.localStorage): AccountStore {
  return {
    async signUp(user, password): Promise<AccessResult> {
      const accounts = readAccounts(storage);
      const key = accountKey(user);
      if (accounts[key]) return { ok: false, reason: 'user-taken' };
      const salt = crypto.getRandomValues(new Uint8Array(16));
      accounts[key] = {
        user: user.trim(),
        salt: toHex(salt),
        hash: await derivePasswordHash(password, salt),
      };
      storage.setItem(ACCESS_ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
      return { ok: true, user: accounts[key].user };
    },

    async logIn(user, password): Promise<AccessResult> {
      const account = readAccounts(storage)[accountKey(user)];
      if (!account) return { ok: false, reason: 'wrong-credentials' };
      const hash = await derivePasswordHash(password, fromHex(account.salt));
      if (hash !== account.hash) return { ok: false, reason: 'wrong-credentials' };
      return { ok: true, user: account.user };
    },
  };
}

function accountKey(user: string): string {
  return user.trim().toLowerCase();
}

function readAccounts(storage: Storage): Record<string, StoredAccount> {
  const raw = storage.getItem(ACCESS_ACCOUNTS_STORAGE_KEY);
  if (!raw) return {};
  try {
    // cast: written by signUp above
    return JSON.parse(raw) as Record<string, StoredAccount>;
  } catch {
    return {};
  }
}

async function derivePasswordHash(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    key,
    256
  );
  return toHex(new Uint8Array(bits));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/.{2}/g) ?? [], (pair) => parseInt(pair, 16));
}

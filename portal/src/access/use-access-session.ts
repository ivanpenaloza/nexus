import { useCallback, useEffect, useState } from 'react';

import { ACCESS_SESSION_STORAGE_KEY } from './constants';

import type { AccessSession, AccountStore, StoredSession } from './types';

/** Remembers who is signed in on this browser, so a reload does not ask again. */
export function useAccessSession(accounts: AccountStore): AccessSession {
  const [session, setSession] = useState(readStoredSession);
  const token = session?.token;

  const signIn = useCallback((email: string, nextToken: string) => {
    const next = { email, token: nextToken };
    window.localStorage.setItem(ACCESS_SESSION_STORAGE_KEY, JSON.stringify(next));
    setSession(next);
  }, []);

  const signOut = useCallback(() => {
    if (token) void accounts.logOut(token);
    forget(token);
    setSession(undefined);
  }, [accounts, token]);

  // A remembered session may have expired or been ended elsewhere.
  useEffect(() => {
    if (!token) return;
    let current = true;
    void accounts.isSessionEnded(token).then((ended) => {
      if (!ended || !current) return;
      forget(token);
      setSession(undefined);
    });
    return () => {
      current = false;
    };
  }, [accounts, token]);

  return { email: session?.email, token, signIn, signOut };
}

/** Forgets this session, but not another one that began since then in another tab. */
function forget(token: string | undefined) {
  if (readStoredSession()?.token === token) {
    window.localStorage.removeItem(ACCESS_SESSION_STORAGE_KEY);
  }
}

function readStoredSession(): StoredSession | undefined {
  if (typeof window === 'undefined') return undefined;
  const raw = window.localStorage.getItem(ACCESS_SESSION_STORAGE_KEY);
  if (!raw) return undefined;
  try {
    // cast: written by signIn above
    const stored = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof stored.email !== 'string' || typeof stored.token !== 'string') return undefined;
    return stored.email && stored.token ? { email: stored.email, token: stored.token } : undefined;
  } catch {
    return undefined;
  }
}

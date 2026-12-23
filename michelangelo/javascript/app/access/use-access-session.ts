import { useCallback, useState } from 'react';

import { ACCESS_SESSION_STORAGE_KEY } from './constants';

import type { AccessSession } from './types';

/** Remembers who is signed in on this browser, so a reload does not ask again. */
export function useAccessSession(): AccessSession {
  const [user, setUser] = useState(readSessionUser);

  const signIn = useCallback((nextUser: string) => {
    window.localStorage.setItem(ACCESS_SESSION_STORAGE_KEY, JSON.stringify({ user: nextUser }));
    setUser(nextUser);
  }, []);

  const signOut = useCallback(() => {
    window.localStorage.removeItem(ACCESS_SESSION_STORAGE_KEY);
    setUser(undefined);
  }, []);

  return { user, signIn, signOut };
}

function readSessionUser(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const raw = window.localStorage.getItem(ACCESS_SESSION_STORAGE_KEY);
  if (!raw) return undefined;
  try {
    // cast: written by signIn above
    const session = JSON.parse(raw) as { user?: unknown };
    return typeof session.user === 'string' && session.user ? session.user : undefined;
  } catch {
    return undefined;
  }
}

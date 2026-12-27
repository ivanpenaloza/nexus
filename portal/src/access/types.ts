export type AccessMode = 'login' | 'signup';

export type AccessResult =
  | { state: 'signed-in'; email: string; token: string }
  /** The account is created when the person writes the code that was sent to them. */
  | { state: 'code-sent' }
  /** Why not, in words for the person. */
  | { state: 'refused'; message: string };

/**
 * Where accounts are created and checked. The access screen only talks to this
 * interface, so a deployment can swap the API-backed store for its identity provider.
 */
export interface AccountStore {
  signUp(email: string, password: string): Promise<AccessResult>;
  confirm(email: string, password: string, code: string): Promise<AccessResult>;
  logIn(email: string, password: string): Promise<AccessResult>;
  /** True only when the server says the session is over. */
  isSessionEnded(token: string): Promise<boolean>;
  logOut(token: string): Promise<void>;
}

export type StoredSession = {
  email: string;
  token: string;
};

export type AccessSession = {
  email?: string;
  token?: string;
  signIn: (email: string, token: string) => void;
  signOut: () => void;
};

export type TerrainHandle = {
  /** Draws again after the calm target changed; needed when motion is reduced. */
  redraw: () => void;
  stop: () => void;
};

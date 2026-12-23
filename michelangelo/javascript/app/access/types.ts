export type AccessMode = 'login' | 'signup';

export type AccessFailure = 'user-taken' | 'wrong-credentials';

export type AccessResult = { ok: true; user: string } | { ok: false; reason: AccessFailure };

/**
 * Where accounts are created and checked. The access screen only talks to this
 * interface, so a deployment can swap the browser store for its identity provider.
 */
export interface AccountStore {
  signUp(user: string, password: string): Promise<AccessResult>;
  logIn(user: string, password: string): Promise<AccessResult>;
}

export type StoredAccount = {
  user: string;
  salt: string;
  hash: string;
};

export type AccessSession = {
  user?: string;
  signIn: (user: string) => void;
  signOut: () => void;
};

export type AccessGlyphKind = 'bars' | 'line' | 'ring';

export type AccessTileTone = 'white' | 'teal' | 'mint' | 'red';

export type AccessTile = {
  title: string;
  description: string;
  glyph: AccessGlyphKind;
  tone: AccessTileTone;
  /** Where the tile flies to when the form opens: x, y and rotation. */
  scatter: readonly [string, string, string];
};

export type AccessTileStyleProps = {
  $scattered: boolean;
  $scatter: readonly [string, string, string];
  $tone: AccessTileTone | 'note';
  $index: number;
  $size?: 'hero' | 'wide';
};

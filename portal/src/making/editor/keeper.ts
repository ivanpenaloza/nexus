import { ApiError } from '../../api/client';

import type { CodeFile } from '../types';

/**
 * Keeps what a person writes, and saves it a moment later. It lives outside the screen, so text is
 * saved also when the person goes to another page. Until the API has it, a copy stays in the
 * browser: closing the tab by accident loses nothing.
 */

export type FileState = 'saved' | 'waiting' | 'saving' | 'conflict' | 'failed';

export type OpenFile = {
  path: string;
  text: string;
  /** The version that the text began from; null when the API does not have the file. */
  version: number | null;
  state: FileState;
  problem: string | null;
};

export type Link = {
  save: (file: {
    path: string;
    text: string;
    version: number | null;
  }) => Promise<{ version: number }>;
  /** The files as the API has them now. */
  read: () => Promise<CodeFile[]>;
  /** Where the copies stay; the browser's by default. */
  storage?: Storage;
};

const WAIT_MS = 800;
const TRY_AGAIN_MS = 5000;

export class Keeper {
  private files = new Map<string, OpenFile>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private going = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();
  private seen: OpenFile[] = [];
  private savedAt: number | null = null;

  constructor(
    private readonly name: string,
    private link: Link
  ) {
    for (const file of this.copies()) {
      this.files.set(file.path, { ...file, state: 'waiting', problem: null });
    }
    this.tell();
  }

  /** The newest way to reach the API: the session can change. */
  use(link: Link) {
    this.link = link;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** All the files; the same list until something changes. */
  all = () => this.seen;

  lastSaved = () => this.savedAt;

  hasUnsaved = () => this.seen.some((file) => file.state !== 'saved');

  /** Takes the files of the API. What the person wrote and is not saved yet stays. */
  load(files: CodeFile[]) {
    const now = new Map(files.map((file) => [file.path, file]));
    for (const [path, file] of [...this.files]) {
      if (file.state === 'saved' && !now.has(path)) this.files.delete(path);
    }
    for (const file of files) {
      const mine = this.files.get(file.path);
      if (mine && mine.state !== 'saved') {
        if (mine.text !== file.text) {
          if (!this.timers.has(file.path) && mine.state === 'waiting') this.later(file.path);
          continue;
        }
        this.forget(file.path);
      }
      this.files.set(file.path, { ...file, state: 'saved', problem: null });
    }
    // A copy of a file that is gone: it is written again, as a new one.
    for (const file of this.files.values()) {
      if (file.state === 'waiting' && !now.has(file.path)) {
        this.files.set(file.path, { ...file, version: null });
        this.later(file.path);
      }
    }
    this.tell();
  }

  write(path: string, text: string) {
    const file = this.files.get(path);
    if (!file || file.text === text) return;
    const isAsking = file.state === 'conflict'; // nothing is sent until the person chooses
    this.put({ ...file, text, state: isAsking ? 'conflict' : 'waiting', problem: file.problem });
    this.copy();
    if (!isAsking) this.later(path);
  }

  /** Saves everything now. False when something could not be saved. */
  async flush(): Promise<boolean> {
    for (;;) {
      const left = this.seen.filter((f) => f.state === 'waiting' || f.state === 'saving');
      const again = this.seen.filter((f) => f.state === 'failed');
      if (!left.length && !again.length) return !this.hasUnsaved();
      await Promise.all([...left, ...again].map((file) => this.save(file.path)));
      if (this.seen.some((f) => f.state === 'failed' || f.state === 'conflict')) return false;
    }
  }

  /** After someone else changed the same file: one of the two texts stays. */
  async choose(path: string, which: 'mine' | 'theirs') {
    const file = this.files.get(path);
    if (!file) return;
    let there: CodeFile | undefined;
    try {
      there = (await this.link.read()).find((one) => one.path === path);
    } catch (error) {
      this.put({ ...this.files.get(path)!, problem: words(error) });
      return;
    }
    const mine = this.files.get(path) ?? file;
    if (which === 'mine') {
      this.put({ ...mine, version: there?.version ?? null, state: 'waiting', problem: null });
      await this.save(path);
      return;
    }
    this.forget(path);
    if (there) this.put({ ...there, state: 'saved', problem: null });
    else this.files.delete(path);
    this.copy();
    this.tell();
  }

  private save(path: string): Promise<void> {
    clearTimeout(this.timers.get(path));
    this.timers.delete(path);
    const before = this.going.get(path);
    if (before) return before;
    const file = this.files.get(path);
    if (!file || file.state === 'saved' || file.state === 'conflict') return Promise.resolve();
    const sent = this.send(file).finally(() => this.going.delete(path));
    this.going.set(path, sent);
    return sent;
  }

  private async send({ path, text, version }: OpenFile) {
    this.put({ ...this.files.get(path)!, state: 'saving', problem: null });
    try {
      const saved = await this.link.save({ path, text, version });
      const now = this.files.get(path);
      if (!now) return;
      const isSame = now.text === text;
      this.savedAt = Date.now();
      this.put({ ...now, version: saved.version, state: isSame ? 'saved' : 'waiting' });
      if (!isSame) this.later(path);
    } catch (error) {
      const now = this.files.get(path);
      if (!now) return;
      const isTaken = error instanceof ApiError && error.status === 409;
      this.put({ ...now, state: isTaken ? 'conflict' : 'failed', problem: words(error) });
      // Without an answer the text is probably fine: it tries again by itself.
      if (error instanceof ApiError && error.status === 0) this.later(path, TRY_AGAIN_MS);
    }
    this.copy();
  }

  private later(path: string, wait = WAIT_MS) {
    clearTimeout(this.timers.get(path));
    this.timers.set(
      path,
      setTimeout(() => {
        this.timers.delete(path);
        // While one save is going, the next one leaves when it ends.
        const before = this.going.get(path);
        if (before) void before.then(() => this.save(path));
        else void this.save(path);
      }, wait)
    );
  }

  private forget(path: string) {
    clearTimeout(this.timers.get(path));
    this.timers.delete(path);
    const file = this.files.get(path);
    if (file) this.files.set(path, { ...file, state: 'saved', problem: null });
    this.copy();
  }

  private put(file: OpenFile) {
    this.files.set(file.path, file);
    this.tell();
  }

  private tell() {
    this.seen = [...this.files.values()];
    for (const listener of this.listeners) listener();
  }

  private get storage() {
    return this.link.storage ?? window.localStorage;
  }

  private copy() {
    const unsaved = [...this.files.values()]
      .filter((file) => file.state !== 'saved')
      .map(({ path, text, version }) => ({ path, text, version }));
    try {
      if (unsaved.length) this.storage.setItem(this.name, JSON.stringify(unsaved));
      else this.storage.removeItem(this.name);
    } catch {
      // A browser without room for the copy still saves in the API.
    }
  }

  private copies(): Pick<OpenFile, 'path' | 'text' | 'version'>[] {
    try {
      return JSON.parse(this.storage.getItem(this.name) ?? '[]') as OpenFile[];
    } catch {
      return [];
    }
  }
}

const words = (error: unknown) =>
  error instanceof ApiError ? error.message : 'It could not be saved. Try again in a moment.';

const keepers = new Map<string, Keeper>();

/** The one of these files. Leaving the editor and coming back finds it as it was. */
export function keeperOf(name: string, link: Link): Keeper {
  const known = keepers.get(name);
  if (known) {
    known.use(link);
    return known;
  }
  const keeper = new Keeper(name, link);
  keepers.set(name, keeper);
  return keeper;
}

export const nameOf = (email: string, project: string, model: string) =>
  `nexus.unsaved.${email}.${project}.${model}`;

/** The files with text that only this browser has, without opening them. */
export function unsavedIn(name: string): string[] {
  const known = keepers.get(name);
  if (known) return known.all().flatMap((file) => (file.state === 'saved' ? [] : [file.path]));
  try {
    const kept = JSON.parse(window.localStorage.getItem(name) ?? '[]') as { path: string }[];
    return kept.map((file) => file.path);
  } catch {
    return [];
  }
}

/** For tests, where each one begins with nothing. */
export const forgetKeepers = () => keepers.clear();

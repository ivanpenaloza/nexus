/** Names and places of the files of a model. The API checks the same rules again. */

export type Asking = 'file' | 'folder' | 'rename';

/** The folder where a file or a folder is; '' for the first level. */
export const parentOf = (path: string) =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

export const lastOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export const isInside = (path: string, folder: string) =>
  path === folder || path.startsWith(`${folder}/`);

/** The path after `from` is called `to`; the same one when it is not part of it. */
export const movedPath = (path: string, from: string, to: string) =>
  isInside(path, from) ? to + path.slice(from.length) : path;

/** Every folder, also those that only a file says that exist. */
export function allFolders(files: string[], folders: string[]): string[] {
  const found = new Set(folders);
  for (const path of [...files, ...folders]) {
    for (let up = parentOf(path); up; up = parentOf(up)) found.add(up);
  }
  return [...found].sort();
}

/** The whole path of a new name, or what is wrong with it. */
export function readName(
  asking: Asking,
  written: string,
  at: string,
  files: string[],
  folders: string[]
): { path: string } | { wrong: string } {
  const all = allFolders(files, folders);
  const here = asking !== 'rename' && all.includes(at) ? at : parentOf(at);
  const name = written.trim().replace(/^\/+|\/+$/g, '');
  if (!name) return { wrong: 'Write a name.' };
  if (!/^[\w.-]+(\/[\w.-]+)*$/.test(name) || name.split('/').some((part) => /^\.+$/.test(part))) {
    return { wrong: 'Use letters, numbers, . - and _' };
  }
  // When something moves, its new place is written from the first level: "training/trees.py".
  const path = asking === 'rename' || !here ? name : `${here}/${name}`;
  if (asking === 'rename' && path === at) return { path };
  if (files.includes(path) || all.includes(path))
    return { wrong: 'That name is already used here.' };
  for (let up = parentOf(path); up; up = parentOf(up)) {
    if (files.includes(up)) return { wrong: `${up} is a file.` };
  }
  if (asking === 'rename' && all.includes(at) && isInside(path, at)) {
    return { wrong: 'A folder cannot go inside itself.' };
  }
  return { path };
}

export type TreeRow = { path: string; depth: number; isFolder: boolean; isShut: boolean };

/** Folders first and by name, as people see them. What is inside a closed one is left out. */
export function treeRows(files: string[], folders: string[], shut: ReadonlySet<string>): TreeRow[] {
  const all = allFolders(files, folders);
  const sorted = [...files].sort();
  const inside = (folder: string, depth: number): TreeRow[] => [
    ...all
      .filter((path) => parentOf(path) === folder)
      .flatMap((path) => [
        { path, depth, isFolder: true, isShut: shut.has(path) },
        ...(shut.has(path) ? [] : inside(path, depth + 1)),
      ]),
    ...sorted
      .filter((path) => parentOf(path) === folder)
      .map((path) => ({ path, depth, isFolder: false, isShut: false })),
  ];
  return inside('', 0);
}

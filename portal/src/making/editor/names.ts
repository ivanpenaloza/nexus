/** Names and places of the files of a model. */

/** The folder where a file or a folder is; '' for the first level. */
const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

export const lastOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Every folder, also those that only a file says that exist. */
export function allFolders(files: string[], folders: string[]): string[] {
  const found = new Set(folders);
  for (const path of [...files, ...folders]) {
    for (let up = parentOf(path); up; up = parentOf(up)) found.add(up);
  }
  return [...found].sort();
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

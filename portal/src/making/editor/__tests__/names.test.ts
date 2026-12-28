import { expect, it } from 'vitest';

import { allFolders, treeRows } from '../names';

const FILES = ['README.md', 'nexus.yaml', 'training/trees.py', 'training/columns.py'];
const FOLDERS = ['data'];

it('knows the folders that only a file has, and hides what is inside a closed one', () => {
  expect(allFolders(['a/b/c.py'], ['z'])).toEqual(['a', 'a/b', 'z']);
  expect(treeRows(FILES, FOLDERS, new Set()).map((r) => `${r.depth} ${r.path}`)).toEqual([
    '0 data',
    '0 training',
    '1 training/columns.py',
    '1 training/trees.py',
    '0 README.md',
    '0 nexus.yaml',
  ]);
  expect(treeRows(FILES, FOLDERS, new Set(['training']))).toHaveLength(4);
});

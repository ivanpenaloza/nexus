import { expect, it } from 'vitest';

import { allFolders, movedPath, readName, treeRows } from '../names';

const FILES = ['README.md', 'nexus.yaml', 'training/trees.py', 'training/columns.py'];
const FOLDERS = ['data'];
const read = (asking: 'file' | 'folder' | 'rename', written: string, at = '') =>
  readName(asking, written, at, FILES, FOLDERS);

it('puts a new file in the folder that is pressed, or beside the file that is', () => {
  expect(read('file', 'rules.py', 'training')).toEqual({ path: 'training/rules.py' });
  expect(read('file', 'rules.py', 'training/trees.py')).toEqual({ path: 'training/rules.py' });
  expect(read('file', ' /new/rules.py ', '')).toEqual({ path: 'new/rules.py' });
  expect(read('folder', 'raw', 'data')).toEqual({ path: 'data/raw' });
});

it.each([
  ['file', '  ', '', 'Write a name.'],
  ['file', 'my file.py', '', 'Use letters, numbers, . - and _'],
  ['file', '../secret', '', 'Use letters, numbers, . - and _'],
  ['file', 'a//b', '', 'Use letters, numbers, . - and _'],
  ['file', 'nexus.yaml', '', 'That name is already used here.'],
  ['folder', 'training', '', 'That name is already used here.'],
  ['file', 'nexus.yaml/inside.py', '', 'nexus.yaml is a file.'],
  ['rename', 'training/old/again', 'training', 'A folder cannot go inside itself.'],
] as const)('refuses a %s called "%s"', (asking, written, at, wrong) => {
  expect(read(asking, written, at)).toEqual({ wrong });
});

it('moves with the whole path, and leaves the same name alone', () => {
  expect(read('rename', 'data/trees.py', 'training/trees.py')).toEqual({ path: 'data/trees.py' });
  expect(read('rename', 'training', 'training')).toEqual({ path: 'training' });
  expect(movedPath('training/trees.py', 'training', 'learning')).toBe('learning/trees.py');
  expect(movedPath('training-old/a.py', 'training', 'learning')).toBe('training-old/a.py');
});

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

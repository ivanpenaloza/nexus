import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';

import { iconOf } from '../file-icon';

const isDrawn = (name: string) => existsSync(`node_modules/material-icon-theme/icons/${name}.svg`);

it.each([
  ['training/trees.py', 'python'],
  ['nexus.yaml', 'yaml'],
  ['README.md', 'readme'],
  ['notes/ideas.md', 'markdown'],
  ['uv.lock', 'uv'],
  ['look.ipynb', 'jupyter'],
  ['Dockerfile', 'docker'],
  ['pyproject.toml', 'python-misc'],
  ['settings.toml', 'toml_light'],
  ['a.b.sql', 'database'],
  ['what.is-this', 'file'],
  ['nothing', 'file'],
])('draws %s as VS Code does', (path, name) => {
  expect(iconOf(path)).toBe(name);
  expect(isDrawn(name)).toBe(true);
});

it.each([
  ['features', 'folder-features'],
  ['tests', 'folder-test'],
  ['deep/training', 'folder-robot'],
  ['inference', 'folder-target'],
  ['production', 'folder-server'],
  ['anything', 'folder'],
])('draws the folder %s, open and shut', (path, name) => {
  expect(iconOf(path, 'shut')).toBe(name);
  expect(iconOf(path, 'open')).toBe(`${name}-open`);
  expect([name, `${name}-open`].every(isDrawn)).toBe(true);
});

it('has a drawing for an open folder of another colour', () => {
  expect(isDrawn(iconOf('.idea', 'open'))).toBe(true);
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ApiError } from '../../../api/client';
import { Keeper } from '../keeper';

const NAME = 'unsaved';
const FILE = { path: 'training/trees.py', text: 'one', version: 1 };

const save = vi.fn((_: { path: string; text: string; version: number | null }) =>
  Promise.resolve({ version: 2 })
);
const read = vi.fn(() => Promise.resolve([{ ...FILE, text: 'theirs', version: 5 }]));

function keeper(files = [FILE]) {
  const made = new Keeper(NAME, { save, read });
  made.load(files);
  return made;
}
const only = (of: Keeper) => of.all()[0];

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  save.mockReset().mockImplementation(() => Promise.resolve({ version: 2 }));
  window.localStorage.clear();
});

it('saves once, a moment after the last letter', async () => {
  const mine = keeper();
  mine.write(FILE.path, 'two');
  mine.write(FILE.path, 'two!');
  expect(only(mine).state).toBe('waiting');
  await vi.advanceTimersByTimeAsync(1000);
  expect(save.mock.calls).toEqual([[{ path: FILE.path, text: 'two!', version: 1 }]]);
  expect(only(mine)).toMatchObject({ state: 'saved', version: 2, text: 'two!' });
});

it('saves again what was written while the first save was going', async () => {
  const mine = keeper();
  let answer = (_: { version: number }) => {};
  save.mockImplementationOnce(() => new Promise((done) => (answer = done)));
  mine.write(FILE.path, 'two');
  await vi.advanceTimersByTimeAsync(1000);
  mine.write(FILE.path, 'three');
  answer({ version: 2 });
  await vi.advanceTimersByTimeAsync(2000);
  expect(save.mock.calls.map(([file]) => [file.text, file.version])).toEqual([
    ['two', 1],
    ['three', 2],
  ]);
  expect(mine.hasUnsaved()).toBe(false);
});

it('keeps both texts until the person chooses, when someone else changed the file', async () => {
  const taken = new ApiError(409, 'changed', 'Someone else changed it.');
  const mine = keeper();
  save.mockRejectedValueOnce(taken);
  mine.write(FILE.path, 'mine');
  expect(await mine.flush()).toBe(false);
  expect(only(mine)).toMatchObject({ state: 'conflict', text: 'mine' });

  mine.write(FILE.path, 'mine, longer');
  await vi.advanceTimersByTimeAsync(5000);
  expect(save).toHaveBeenCalledTimes(1);

  await mine.choose(FILE.path, 'mine');
  expect(save).toHaveBeenLastCalledWith({ path: FILE.path, text: 'mine, longer', version: 5 });
  expect(only(mine).state).toBe('saved');

  save.mockRejectedValueOnce(taken);
  mine.write(FILE.path, 'mine again');
  await mine.flush();
  await mine.choose(FILE.path, 'theirs');
  expect(only(mine)).toMatchObject({ state: 'saved', text: 'theirs', version: 5 });
});

it('tries again by itself when Nexus did not answer, and at once when asked', async () => {
  const mine = keeper();
  save.mockRejectedValueOnce(new ApiError(0, 'unavailable', 'Nexus could not be reached.'));
  mine.write(FILE.path, 'two');
  await vi.advanceTimersByTimeAsync(1000);
  expect(only(mine)).toMatchObject({ state: 'failed', problem: 'Nexus could not be reached.' });
  await vi.advanceTimersByTimeAsync(5000);
  expect(only(mine).state).toBe('saved');

  save.mockRejectedValueOnce(new ApiError(413, 'too-large', 'The file is too large.'));
  mine.write(FILE.path, 'three');
  expect(await mine.flush()).toBe(false);
  await vi.advanceTimersByTimeAsync(9000);
  expect(only(mine).state).toBe('failed');
  expect(await mine.flush()).toBe(true);
});

it('finds after closing the browser what was not saved', async () => {
  save.mockRejectedValue(new ApiError(500, 'error', 'No.'));
  const before = keeper();
  before.write(FILE.path, 'written before closing');
  await before.flush();

  save.mockReset().mockResolvedValue({ version: 2 });
  const after = keeper();
  expect(only(after).text).toBe('written before closing');
  await vi.advanceTimersByTimeAsync(1000);
  expect(save).toHaveBeenCalledWith({
    path: FILE.path,
    text: 'written before closing',
    version: 1,
  });
  expect(window.localStorage.getItem(NAME)).toBeNull();
});

it('takes the files of the API, and never over text that is not saved', () => {
  const mine = keeper([FILE, { path: 'README.md', text: 'a', version: 1 }]);
  mine.write(FILE.path, 'mine');
  mine.load([{ ...FILE, text: 'theirs', version: 3 }]);
  expect(mine.all().map((file) => [file.path, file.text])).toEqual([[FILE.path, 'mine']]);
});

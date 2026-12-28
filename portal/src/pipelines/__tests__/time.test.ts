import { expect, it } from 'vitest';

import { lasted, minutes, timeLimit } from '../time';

it('never says that something took no time', () => {
  expect([0.02, 0.4, 1.3, 9.9, 10.2, 130].map(minutes)).toEqual([
    '0.1 s',
    '0.4 s',
    '1.3 s',
    '9.9 s',
    '0:10',
    '2:10',
  ]);
  expect([0, 0.4, 1.3, 57, 372, 3840].map(lasted)).toEqual([
    '0 s',
    '0.4 s',
    '1 s',
    '57 s',
    '6 min 12 s',
    '1 h 4 min',
  ]);
});

it('keeps round steps of an axis as they were', () => {
  expect([0, 1, 60].map(minutes)).toEqual(['0:00', '0:01', '1:00']);
});

it('says a limit as a person would', () => {
  expect([30, 60, 360, 10080].map(timeLimit)).toEqual([
    '30 minutes',
    '60 minutes',
    '6 hours',
    '7 days',
  ]);
});

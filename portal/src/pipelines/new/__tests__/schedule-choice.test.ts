import { expect, it } from 'vitest';

import { checkChoice, choiceOf, NEW_CHOICE } from '../schedule-choice';

it.each([
  ['0 9 * * *', 'day'],
  ['30 6 * * 1,3,5', 'week'],
  ['5 0 28 * *', 'month'],
  ['*/15 * * * *', 'cron'],
  ['0 9 31 * *', 'cron'],
  ['0 9 1 * 1', 'cron'],
  ['0 9 * 1-6 *', 'cron'],
])('reads %s and writes the same', (schedule, repeat) => {
  const choice = choiceOf(schedule, null);
  expect(choice.repeat).toBe(repeat);
  expect(checkChoice(choice)).toMatchObject({ schedule, isRight: true });
});

it('understands the other ways to write days of the week', () => {
  expect(choiceOf('0 9 * * 1-5', null).weekdays).toEqual([1, 2, 3, 4, 5]);
  expect(choiceOf('0 9 * * 6,7', null).weekdays).toEqual([0, 6]);
  expect(choiceOf('0 9 * * 0-6', null).repeat).toBe('day');
});

it('keeps no limit for a pipeline that runs only by hand', () => {
  expect(checkChoice({ ...NEW_CHOICE, repeat: 'hand', finishBy: '10:00' })).toMatchObject({
    schedule: null,
    finish_by: null,
    isRight: true,
  });
});

it('says what to correct', () => {
  const problems = (part: object, usual?: number) =>
    checkChoice({ ...NEW_CHOICE, ...part }, usual).problems;
  expect(problems({ at: '25:00' }).at).toBeDefined();
  expect(problems({ repeat: 'week', weekdays: [] }).weekdays).toBeDefined();
  expect(problems({ finishBy: '08:00' }).finishBy).toContain('after it starts');
  expect(problems({ finishBy: '09:10' }, 3600).finishBy).toContain('too short');
  expect(problems({ repeat: 'cron', cron: '0 9 *' }).cron).toBeDefined();
  expect(problems({ at: '9:00', finishBy: '9:30' })).toEqual({});
});

import { expect, it } from 'vitest';

import { DETAIL, LIVE_RUN, run, RUNS } from '../../__tests__/samples';
import { axisOf, expectedOf, piecesOf } from '../gantt-parts';
import { placeNotes } from '../grid-notes';
import { summaryOf } from '../overview';
import { daysWithoutGoodRun } from '../past-days';
import { planOf } from '../plan';
import { limitSeconds, timeScale } from '../scale';

import type { RunBlock } from '../../types';

const moment = (second: number) => new Date(Date.UTC(2026, 11, 24, 15, 0, second)).toISOString();
const ms = (second: number) => new Date(moment(second)).getTime();

it('scales from seconds to hours, and cuts only what would flatten the rest', () => {
  expect(timeScale([57, 60, 62], 60)).toMatchObject({ top: 75, ticks: [0, 15, 30, 45, 60, 75] });
  const hours = timeScale([7000, 7400], 7200);
  expect(hours.top).toBeGreaterThan(7400);
  expect(hours.ticks.length).toBeLessThan(8);

  const withLate = timeScale([57, 60, 2160], 60);
  expect(withLate.top).toBe(75);
  expect(withLate.isCut(2160)).toBe(true);
  expect(withLate.isCut(60)).toBe(false);
});

it('finds the time limit, also after midnight', () => {
  expect(limitSeconds({ schedule: '0 9 * * *', finish_by: '09:30' })).toBe(1800);
  expect(limitSeconds({ schedule: '30 23 * * *', finish_by: '00:15' })).toBe(2700);
  expect(limitSeconds({ schedule: null, finish_by: '09:30' })).toBeNull();
  expect(limitSeconds({ schedule: '*/5 * * * *', finish_by: '09:30' })).toBeNull();
});

it('draws every try and the wait between them', () => {
  const block: RunBlock = {
    ...LIVE_RUN.blocks[1],
    state: 'running',
    started_at: moment(40),
    finished_at: null,
    usual_seconds: 20,
    attempts: [
      {
        attempt: 1,
        state: 'failed',
        started_at: moment(0),
        finished_at: moment(10),
        seconds: 10,
        message: null,
      },
      {
        attempt: 2,
        state: 'running',
        started_at: moment(40),
        finished_at: null,
        seconds: null,
        message: null,
      },
    ],
  };
  expect(piecesOf(block, ms(50))).toEqual([
    { from: ms(0), to: ms(10), kind: 'failed' },
    { from: ms(10), to: ms(40), kind: 'wait' },
    { from: ms(40), to: ms(50), kind: 'running' },
  ]);
  expect(expectedOf([block], [], ms(0), ms(50)).get(block.id)).toEqual({
    from: ms(50),
    to: ms(60),
    kind: 'expected',
  });
});

it('expects a block that is tried again, and those after it, from its next try', () => {
  const [, features, score] = LIVE_RUN.blocks;
  const failed: RunBlock = {
    ...features,
    state: 'retrying',
    started_at: moment(0),
    finished_at: null,
    usual_seconds: 9,
    retry_at: moment(300),
  };
  const later: RunBlock = { ...score, state: 'waiting', started_at: null, finished_at: null };
  const expected = expectedOf([failed, later], DETAIL.connections, ms(0), ms(20));
  expect(expected.get(features.id)?.from).toBe(ms(300));
  expect(expected.get(score.id)?.from).toBe(ms(309));
});

it('plans blocks after all those they need', () => {
  const plan = planOf(DETAIL.blocks, DETAIL.connections);
  expect(plan.get('score_new')).toEqual({ from: 20, to: 30 });
  expect(plan.get('evaluate')).toEqual({ from: 30, to: 44 });
});

it('puts the hours of the Gantt at round times', () => {
  const axis = axisOf(ms(5), ms(65));
  expect(axis.from).toBe(ms(0));
  expect(axis.to).toBeGreaterThanOrEqual(ms(65));
  expect(axis.hasSeconds).toBe(true);
});

it('writes notes only where they cover no other bar', () => {
  const bars = RUNS.map((one) => ({
    run: one,
    seconds: one.seconds,
    height: one.is_late ? 160 : 100,
    isCut: one.is_late,
  }));
  const place = { titles: new Map([['features', 'Features']]), zone: 'UTC', step: 24, base: 184 };
  const notes = placeNotes({ ...place, bars, taken: null });
  expect(notes.map((note) => note.day)).toEqual(['8 Dec', '3 Dec']);
  expect(notes[0]).toMatchObject({ text: 'Features worked on try 2', run: 14 });
  for (const note of notes) expect(note.top).toBeGreaterThanOrEqual(0);

  const tall = bars.map((bar) => ({ ...bar, height: 184 }));
  expect(placeNotes({ ...place, bars: tall, taken: null })).toEqual([]);
});

it('counts the runs that finished, were late, failed or were missed', () => {
  const runs = [
    run(1, '2026-12-01', 9),
    run(2, '2026-12-02', 9, 'late'),
    run(3, '2026-12-03', 9, 'failed'),
    run(4, '2026-12-04', 9, 'missed'),
    run(5, '2026-12-05', 9, 'running'),
  ];
  expect(summaryOf(runs, true, true)).toBe(
    '2 runs finished, 1 of them on time. 1 failed and 1 was missed.'
  );
  expect(summaryOf(runs, false, false)).toBe(
    'In the last 5 runs, 2 finished. 1 failed and 1 was missed.'
  );
  expect(daysWithoutGoodRun(runs)).toEqual(['2026-12-03', '2026-12-04']);
  expect(daysWithoutGoodRun([...runs, run(6, '2026-12-03', 12)])).toEqual(['2026-12-04']);
});

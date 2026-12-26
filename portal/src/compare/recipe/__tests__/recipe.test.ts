import { expect, it } from 'vitest';

import {
  atMostBox,
  bestBox,
  bestFirst,
  filesOf,
  kpiAxis,
  mainSettings,
  passes,
  relations,
  settingAxes,
  shareOf,
  triedOn,
  valueAt,
} from '../recipe';

import type { KpiHead, TrainingRun } from '../../../api/types';

const AUC: KpiHead = {
  name: 'auc',
  label: 'AUC',
  description: '',
  higher_is_better: true,
  unit: 'ratio',
};
const ERROR: KpiHead = { ...AUC, name: 'error', label: 'Error', higher_is_better: false };

const run = (i: number, settings: TrainingRun['settings'], auc?: number): TrainingRun => ({
  id: `r${i}`,
  name: `Run ${i}`,
  version: i === 1 ? 3 : null,
  started_at: null,
  settings,
  results: auc === undefined ? {} : { 'august.csv': { auc, error: 1 - auc } },
});

// Deeper trees are worse here, and the learning rate says nothing.
const RUNS = Array.from({ length: 12 }, (_, i) =>
  run(
    i + 1,
    { max_depth: i + 1, eta: i % 2 ? 0.1 : 0.01, seed: 1, booster: 'gbtree' },
    0.9 - i / 100
  )
);
const tried = triedOn(RUNS, 'august.csv');
const auc = kpiAxis(AUC, tried)!;

it('only looks at the runs measured on the same file', () => {
  const runs = [
    ...RUNS,
    run(13, { max_depth: 2 }),
    { ...run(14, {}), results: { 'july.csv': {} } },
  ];
  expect(filesOf(runs)).toEqual([
    { name: 'august.csv', runs: 12 },
    { name: 'july.csv', runs: 1 },
  ]);
  expect(triedOn(runs, 'august.csv')).toHaveLength(12);
  expect(tried[0].label).toBe('Version 3');
});

it('has an axis for each setting that differs and is a number', () => {
  expect(settingAxes(tried).map((axis) => axis.label)).toEqual(['Tree depth', 'Learning rate']);
});

it('puts the best value of a KPI on top, also when lower is better', () => {
  const error = kpiAxis(ERROR, tried)!;
  expect(shareOf(auc, 0.9)).toBe(1);
  expect(shareOf(error, error.low)).toBe(1);
  expect(valueAt(error, shareOf(error, 0.15))).toBeCloseTo(0.15);
});

it('gives the learning rate a scale that multiplies', () => {
  const rate = settingAxes(tried)[1];
  expect(shareOf(rate, Math.sqrt(0.01 * 0.1))).toBeCloseTo(0.5);
  expect(valueAt(rate, 0.5)).toBeCloseTo(0.0316, 3);
});

it('keeps the best runs, or the ones inside every box', () => {
  const ordered = bestFirst(tried, auc);
  const depth = settingAxes(tried)[0];
  const best = ordered.filter((r) => passes(r, [auc], bestBox(ordered, auc)));
  expect(best.map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r4']);

  const boxes = { ...bestBox(ordered, auc), ...atMostBox(depth, 2) };
  expect(ordered.filter((r) => passes(r, [auc, depth], boxes)).map((r) => r.id)).toEqual([
    'r1',
    'r2',
  ]);
  // A run that did not record a setting cannot pass a box on it.
  expect(passes({ ...tried[0], settings: {} }, [depth], atMostBox(depth, 2))).toBe(false);
});

it('says how much each setting goes with the KPI', () => {
  const [first, second] = relations(settingAxes(tried), auc, tried);
  expect([first.axis.label, first.strength, first.size]).toEqual(['Tree depth', -1, 'strong']);
  expect([second.axis.label, second.size]).toEqual(['Learning rate', 'weak']);
  expect(relations(settingAxes(tried), auc, tried.slice(0, 7))).toEqual([]);
});

it('draws the settings that matter most when there are many', () => {
  const many = tried.map((r, i) => ({
    ...r,
    settings: {
      ...r.settings,
      ...Object.fromEntries(Array.from({ length: 10 }, (_, k) => [`other_${k}`, (i * 7 + k) % 5])),
    },
  }));
  const kept = mainSettings(settingAxes(many), auc, many);
  expect(kept).toHaveLength(8);
  expect(kept[0].label).toBe('Tree depth');
});

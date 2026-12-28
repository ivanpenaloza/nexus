import { expect, it } from 'vitest';

import {
  ACCOUNTS_DETAIL,
  BUREAU,
  EMPTY,
  FEATURES_DETAIL,
  RULES,
} from '../../data/__tests__/samples';
import {
  choiceOf,
  featuresOf,
  goldSettings,
  problemOf,
  sameFeatures,
  settingsWith,
  splitsWith,
  toggleFeature,
  toggleSource,
  whyNot,
} from '../flow/choice';

import type { TableDetail } from '../../data/types';

const bureau: TableDetail = {
  ...BUREAU,
  settings: null,
  versions: [],
  rules: {
    ...RULES,
    columns: [
      ...RULES.columns.slice(0, 2),
      { ...RULES.columns[4], name: 'score' },
      { ...RULES.columns[4], name: 'enquiries' },
    ],
  },
};
const sources = [ACCOUNTS_DETAIL, bureau];
const gold = goldSettings(FEATURES_DETAIL);
const now = choiceOf(gold, sources, {}, 'outcomes');

it('offers what can be a feature, and never who, when or anything personal', () => {
  expect(featuresOf(ACCOUNTS_DETAIL)).toEqual(['card_use', 'late_payments']);
});

it('reads no columns as all of them', () => {
  expect(now).toEqual({
    features: { 'card-accounts': ['card_use', 'late_payments'], bureau: ['score'] },
    outcomes: 'outcomes',
    validation: 15,
  });
});

it('changes nothing when nothing was changed', () => {
  expect(settingsWith(gold, sources, now)).toEqual(gold);
});

it('takes out one feature, and keeps the days of the table that gives it', () => {
  const next = toggleFeature(toggleFeature(now, ACCOUNTS_DETAIL, 'card_use'), bureau, 'enquiries');
  expect(settingsWith(gold, sources, next)).toEqual({
    ...gold,
    columns: ['late_payments'],
    tables: [{ table: 'bureau', columns: [], within: 45 }],
  });
});

it('takes out a source with all its features, and puts it back', () => {
  const without = toggleSource(now, bureau);
  expect(settingsWith(gold, sources, without).tables).toEqual([]);
  expect(toggleSource(without, bureau).features.bureau).toEqual(['score', 'enquiries']);
  // The last feature of a source takes the source out too.
  const none = toggleFeature(now, bureau, 'score');
  expect(settingsWith(gold, sources, none).tables).toEqual([]);
  expect(sameFeatures(none, without)).toBe(true);
});

it('says what is missing', () => {
  expect(problemOf(now, ACCOUNTS_DETAIL)).toBeNull();
  expect(problemOf({ ...now, features: {} }, ACCOUNTS_DETAIL)).toBe('Choose one feature or more.');
  expect(problemOf(toggleSource(now, ACCOUNTS_DETAIL), ACCOUNTS_DETAIL)).toMatch(
    /Card accounts: the table begins with it/
  );
});

it('says why a table cannot be joined', () => {
  const empty: TableDetail = { ...EMPTY, rules: RULES, settings: null, versions: [] };
  expect(whyNot(empty)).toBe('Has no clean data yet');
  expect(whyNot({ ...bureau, rules: { ...RULES, day: null } })).toBe('Does not say the day');
  expect(whyNot(bureau)).toBeNull();
});

it('keeps a split that is not one of the usual ones', () => {
  expect(splitsWith(25).map(({ label }) => label)).toEqual([
    '85 / 15',
    '80 / 20',
    '75 / 25',
    '70 / 30',
  ]);
});

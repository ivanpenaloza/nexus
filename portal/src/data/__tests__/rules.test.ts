import { expect, it } from 'vitest';

import { ruleWords } from '../columns';
import { nameOf } from '../new-table-dialog';
import {
  customerOf,
  isNeeded,
  problemOf,
  toRules,
  withCustomer,
  withDay,
  withKind,
} from '../rules';
import { shareWords, sizeWords } from '../words';
import { RULES } from './samples';

const kindOf = (rules: typeof RULES, name: string) =>
  rules.columns.find((column) => column.name === name)?.kind;

it('completes the first idea of a file with the usual values', () => {
  const rules = toRules({
    columns: [{ name: 'a', kind: 'whole', required: false, day_first: false }],
    key: ['a'],
    day: null,
    outcome: null,
  });
  expect(rules).toMatchObject({ known_after: 0, adds: false, most_bad: 5 });
  expect(rules.columns[0]).toMatchObject({ least: null, most: null });
});

it('has only one customer, and the key follows it until someone chooses another key', () => {
  const next = withCustomer(RULES, 'late_payments');
  expect(customerOf(next)).toBe('late_payments');
  expect(kindOf(next, 'account_id')).toBe('text');
  expect(next.key).toEqual(['late_payments', 'day']);

  const chosen = { ...RULES, key: ['account_id'] };
  expect(withDay(chosen, null).key).toEqual(['account_id']);
});

it('forgets what a column can no longer be when its kind changes', () => {
  const rules = { ...RULES, outcome: 'late_payments' };
  expect(withKind(rules, 'late_payments', 'text').outcome).toBeNull();
  expect(withKind(rules, 'day', 'text')).toMatchObject({ day: null, outcome: null });
  expect(withKind(rules, 'day', 'personal').key).toEqual(['account_id']);
  const text = withKind(rules, 'card_use', 'text');
  expect(text.columns.find((c) => c.name === 'card_use')).toMatchObject({ least: null });
});

it('says what is wrong before asking the API', () => {
  expect(problemOf(RULES)).toBeUndefined();
  expect(problemOf({ ...RULES, key: [] })).toMatch(/which row it is/);
  const columns = RULES.columns.map((c) => (c.name === 'card_use' ? { ...c, least: 9 } : c));
  expect(problemOf({ ...RULES, columns })).toMatch(/smallest value of card_use/);
});

it('never lets the customer, the day or the key be empty', () => {
  const needed = RULES.columns.filter((column) => isNeeded(RULES, column));
  expect(needed.map((column) => column.name)).toEqual(['account_id', 'day']);
});

it('writes names, rules, shares and sizes as people read them', () => {
  expect(nameOf('card_accounts-2026-08.csv')).toBe('Card accounts');
  expect(ruleWords(RULES.columns[3])).toBe('From 0 to 1.5');
  expect([0, 0.0004, 0.0172, 0.5].map(shareWords)).toEqual(['0%', 'under 0.1%', '1.7%', '50%']);
  expect([12, 14_200, 2_400_000].map(sizeWords)).toEqual(['12 bytes', '14 kB', '2.4 MB']);
});

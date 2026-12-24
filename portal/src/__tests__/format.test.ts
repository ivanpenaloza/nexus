import { expect, it } from 'vitest';

import { formatKpi, formatPeriod, KEY_PATTERN, toKey } from '../components/format';

it('shows ratios as percentages and other numbers with a few digits', () => {
  expect(formatKpi(0.8871, 'ratio')).toBe('88.7%');
  expect(formatKpi(1.9462, 'number')).toBe('1.946');
  expect(formatKpi(12345.6, 'number')).toBe('12,346');
  expect(formatKpi(null, 'ratio')).toBe('n/a');
});

it('turns a name into an identifier the API accepts', () => {
  expect(toKey('Retail credit risk')).toBe('retail-credit-risk');
  expect(toKey('  Crédito & Nómina 2027 ')).toBe('credito-nomina-2027');
  expect(KEY_PATTERN.test(toKey('Retail credit risk'))).toBe(true);
});

it('writes the days of the records without repeating the month or the year', () => {
  expect(formatPeriod('2026-09-01', '2026-09-30')).toBe('1 to 30 Sep 2026');
  expect(formatPeriod('2026-01-01', '2026-03-31')).toBe('1 Jan to 31 Mar 2026');
  expect(formatPeriod('2025-12-01', '2026-01-31')).toBe('1 Dec 2025 to 31 Jan 2026');
  expect(formatPeriod('2026-09-30', '2026-09-30')).toBe('30 Sep 2026');
});

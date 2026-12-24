import { expect, it } from 'vitest';

import { formatKpi, KEY_PATTERN, toKey } from '../components/format';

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

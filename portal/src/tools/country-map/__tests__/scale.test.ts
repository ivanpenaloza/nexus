import { expect, it } from 'vitest';

import { axisOf, changeScale, colorOf, formatChange, levelScale, niceStep } from '../scale';

it('takes round steps', () => {
  expect([0.033, 0.0041, 7, 0].map(niceStep)).toEqual([0.04, 0.005, 10, 0.01]);
});

it('cuts the values at round numbers around the middle one', () => {
  const values = [0.31, 0.35, 0.36, 0.38, 0.39, 0.4, 0.41, 0.42, 0.44, 0.45, 0.46];
  const scale = levelScale(values, 'ratio');
  expect(scale.classes.map((c) => c.label)).toEqual([
    'under 36%',
    '36% to 40%',
    '40% to 44%',
    '44% or more',
  ]);
  expect(colorOf(scale, 0.36)).toBe(scale.classes[1].color);
  expect(colorOf(scale, 0.9)).toBe(scale.classes[3].color);
});

it('shows a change in points, blue where the KPI became better', () => {
  expect(formatChange(-0.027, 'ratio')).toBe('−2.7 points');
  expect(formatChange(0.4, 'number')).toBe('+0.4');
  expect(formatChange(-0.0001, 'ratio')).toBe('0.0 points');
  const better = changeScale([-0.03, 0.05], 'ratio', true);
  const worse = changeScale([-0.03, 0.05], 'ratio', false);
  expect(better.classes[0].color).toBe(worse.classes[4].color);
  expect(better.classes[4].label).toBe('+4 or more');
});

it('keeps every value inside an axis with round ends', () => {
  const axis = axisOf([0.308, 0.454, 0.337], 'ratio', false);
  expect([axis.low, axis.high]).toEqual([0.3, 0.5]);
  expect(axis.ticks[0].label).toBe('30%');
  expect(axisOf([0.4], 'ratio', false).high).toBeGreaterThan(0.4);
});

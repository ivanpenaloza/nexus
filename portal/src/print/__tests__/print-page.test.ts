import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { printPage } from '../print-page';

const print = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('print', print.mockReset());
  window.history.pushState({}, '', '/p/risk/evaluations/7');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const show = (inside: string) => {
  document.body.innerHTML = `<main id="content"><h1>August</h1>${inside}</main>`;
};

it('waits until everything is read and every chart is drawn', async () => {
  show('<div role="status" aria-label="Loading"></div>');
  const printed = printPage();
  await vi.advanceTimersByTimeAsync(2000);
  show('<div data-chart></div>');
  await vi.advanceTimersByTimeAsync(2000);
  expect(print).not.toHaveBeenCalled();

  show('<div data-chart><svg></svg></div>');
  print.mockImplementation(() => expect(document.documentElement.dataset.printing).toBe(''));
  await vi.advanceTimersByTimeAsync(2000);
  await expect(printed).resolves.toBe(true);
  expect(print).toHaveBeenCalledOnce();
  expect(document.documentElement.dataset.printing).toBeUndefined();
});

it('waits for the page it was asked to print, not the one that was open', async () => {
  show('');
  const printed = printPage('/p/risk/compare');
  await vi.advanceTimersByTimeAsync(2000);
  expect(print).not.toHaveBeenCalled();
  window.history.pushState({}, '', '/p/risk/compare');
  await vi.advanceTimersByTimeAsync(2000);
  await expect(printed).resolves.toBe(true);
});

it('does not print when the person goes to another page', async () => {
  show('<div role="status" aria-label="Loading"></div>');
  const printed = printPage();
  await vi.advanceTimersByTimeAsync(1000);
  window.history.pushState({}, '', '/engine');
  show('');
  await vi.advanceTimersByTimeAsync(2000);
  await expect(printed).resolves.toBe(false);
  expect(print).not.toHaveBeenCalled();
});

it('gives up on a page that never finishes', async () => {
  show('<div role="status" aria-label="Loading"></div>');
  const printed = printPage();
  await vi.advanceTimersByTimeAsync(31_000);
  await expect(printed).resolves.toBe(false);
});

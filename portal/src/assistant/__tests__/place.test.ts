import { describe, expect, it } from 'vitest';

import { besideSymbol, cornerOf, marginOf, placeOf, SYMBOL } from '../place';

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 760 };
const TABLET = { width: 1024, height: 768 };
const WALL = { width: 2560, height: 1440 };
const SCREENS = [PHONE, TABLET, DESK, WALL, { width: 320, height: 420 }];

describe('the place of the symbol', () => {
  it('is the same after it is saved and read again', () => {
    for (const corner of [
      { left: 272, top: 372 },
      { left: 1100, top: 60 },
    ]) {
      expect(cornerOf(placeOf(corner, DESK), DESK)).toEqual(corner);
    }
  });

  it('is in the same part of every screen', () => {
    const middle = placeOf({ left: 692, top: 422 }, DESK);
    for (const size of SCREENS) {
      const { left, top } = cornerOf(middle, size);
      expect(Math.abs(left + SYMBOL / 2 - size.width / 2)).toBeLessThanOrEqual(1);
      expect(Math.abs(top + SYMBOL / 2 - size.height / 2)).toBeLessThanOrEqual(1);
    }
  });

  it('left at an edge, is at that edge of every screen with the margin of that screen', () => {
    const saved = placeOf({ left: 9000, top: 9000 }, DESK);
    for (const size of SCREENS) {
      const { left, top } = cornerOf(saved, size);
      expect(size.width - left - SYMBOL).toBe(marginOf(size));
      expect(size.height - top - SYMBOL).toBe(marginOf(size));
    }
    expect(cornerOf(placeOf({ left: -90, top: -90 }, PHONE), DESK).left).toBe(marginOf(DESK));
  });

  it('has a margin that grows with the screen and is wider than a scroll bar over it', () => {
    const margins = [PHONE, TABLET, DESK, WALL].map(marginOf);
    expect(margins).toEqual([16, 20, 29, 36]);
  });

  it('is always whole inside the window, wherever it was dragged', () => {
    for (const corner of [
      { left: -500, top: -500 },
      { left: 9000, top: 9000 },
    ]) {
      const { left, top } = cornerOf(placeOf(corner, DESK), DESK);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(left + SYMBOL).toBeLessThanOrEqual(DESK.width);
      expect(top + SYMBOL).toBeLessThanOrEqual(DESK.height);
    }
  });

  it('has a first place for someone who never moved it', () => {
    const { left } = cornerOf(null, DESK);
    expect(left).toBeGreaterThan(DESK.width / 2);
  });
});

describe('the chat window', () => {
  it('opens on the side with more room, without covering the symbol', () => {
    const right = besideSymbol({ left: 1260, top: 500 }, DESK);
    expect(right.left + right.width).toBeLessThan(1260);
    const left = besideSymbol({ left: 60, top: 500 }, DESK);
    expect(left.left).toBeGreaterThan(60 + SYMBOL);
  });

  it('is whole on every screen, with the symbol anywhere', () => {
    for (const size of [DESK, PHONE, { width: 1024, height: 500 }, { width: 320, height: 420 }]) {
      for (const x of [0, 0.3, 0.5, 1]) {
        for (const y of [0, 0.5, 1]) {
          const at = besideSymbol(cornerOf({ x, y }, size), size);
          expect(at.left).toBeGreaterThanOrEqual(0);
          expect(at.top).toBeGreaterThanOrEqual(0);
          expect(at.left + at.width).toBeLessThanOrEqual(size.width);
          expect(at.top + at.height).toBeLessThanOrEqual(size.height);
        }
      }
    }
  });

  it('leaves the bar of Nexus in sight when there is room for both', () => {
    expect(besideSymbol({ left: 1260, top: 20 }, DESK).top).toBeGreaterThanOrEqual(72);
  });
});

import type { Place } from './types';

/** The width and height of the symbol, large enough for a finger. */
export const SYMBOL = 56;
const FIRST: Place = { x: 1, y: 0.65 };

const WINDOW = { width: 440, height: 690, gap: 12 };
const BAR = 72; // the bar of Nexus stays in sight when there is room for both
const PHONE = 600; // pixels: narrower than this, the chat takes nearly the whole width

/** What can be seen of the page, without its scroll bar. */
export type Size = { width: number; height: number };

const between = (low: number, value: number, high: number) =>
  Math.max(low, Math.min(value, Math.max(low, high)));

/**
 * The space kept free around the symbol: 16 pixels on a phone, about 29 on a laptop and 36 on a
 * large screen. It is never less than 16, because the scroll bar of phones and Macs is drawn over
 * the page and is not taken out of its width.
 */
export const marginOf = (size: Size) => Math.round(between(16, size.width * 0.02, 36));

/** How far the symbol can go from the top left corner. */
function room(size: Size) {
  const margin = marginOf(size);
  return {
    margin,
    across: Math.max(0, size.width - SYMBOL - 2 * margin),
    down: Math.max(0, size.height - SYMBOL - 2 * margin),
  };
}

/**
 * Where to draw the symbol. Its place is a share of the room it has, not of the window: one left
 * at the right edge is at the right edge of every screen, with the margin of that screen.
 */
export function cornerOf(place: Place | null, size: Size): { left: number; top: number } {
  const { x, y } = place ?? FIRST;
  const { margin, across, down } = room(size);
  return {
    left: Math.round(margin + between(0, x, 1) * across),
    top: Math.round(margin + between(0, y, 1) * down),
  };
}

/** The place, from 0 to 1, of a symbol drawn at a corner. */
export function placeOf(corner: { left: number; top: number }, size: Size): Place {
  const { margin, across, down } = room(size);
  const share = (value: number, most: number) =>
    most ? Math.round(between(0, (value - margin) / most, 1) * 10000) / 10000 : 0;
  return { x: share(corner.left, across), y: share(corner.top, down) };
}

/** The chat window: beside the symbol, on the side with more room, and always whole. */
export function besideSymbol(corner: { left: number; top: number }, size: Size) {
  const edge = size.width < PHONE ? 8 : marginOf(size);
  const width = Math.min(WINDOW.width, size.width - 2 * edge);
  const height = Math.min(
    WINDOW.height,
    Math.max(size.height - BAR - edge, 420),
    size.height - 2 * edge
  );
  const isOnTheRight = corner.left + SYMBOL / 2 > size.width / 2;
  const beside = isOnTheRight
    ? corner.left - WINDOW.gap - width
    : corner.left + SYMBOL + WINDOW.gap;
  const left = between(edge, beside, size.width - width - edge);
  const lowest = size.height - height - edge;
  const top = between(Math.min(BAR, lowest), corner.top + SYMBOL - height, lowest);
  return {
    left,
    top,
    width,
    height,
    /** It grows out of the symbol. */
    origin: `${isOnTheRight ? 'right' : 'left'} ${Math.round(corner.top + SYMBOL / 2 - top)}px`,
  };
}

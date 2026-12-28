import type { TableDetail } from '../../data/types';

/** Where each card of the drawing is. Features are one under the other, beside their source. */
export type Place = { left: number; top: number; width: number; height: number };

export const WIDTH = 1360;
const HEAD = 100; // the names of the zones and of the columns
const ROW = 56;
const CARD = 48;

export const COLUMNS = {
  sources: { left: 12, width: 224 },
  clean: { left: 290, width: 124 },
  features: { left: 470, width: 224 },
  store: { left: 752, width: 180 },
  sets: { left: 984, width: 364 },
};

export type SourceRow = {
  source: TableDetail;
  /** Empty for the outcomes, which have one card with their name. */
  features: string[];
  isOutcome: boolean;
  place: Place;
  clean: Place;
  cards: Place[];
};

export function layOut(sources: { table: TableDetail; features: string[]; isOutcome: boolean }[]) {
  let row = 0;
  const rows = sources.map(({ table, features, isOutcome }): SourceRow => {
    const cards = Math.max(features.length, 1);
    const top = HEAD + row * ROW;
    const middle = top + ((cards - 1) * ROW) / 2;
    row += cards;
    const at = (column: { left: number; width: number }, y: number) => ({
      ...column,
      top: y,
      height: CARD,
    });
    return {
      source: table,
      features,
      isOutcome,
      place: at(COLUMNS.sources, middle),
      clean: at(COLUMNS.clean, middle),
      cards: Array.from({ length: cards }, (_, i) => at(COLUMNS.features, top + i * ROW)),
    };
  });
  const sets = [0, 1, 2].map((i) => ({ ...COLUMNS.sets, top: HEAD + i * 108, height: 96 }));
  const split = { ...COLUMNS.sets, top: HEAD + 324, height: 112 };
  const daily = { ...COLUMNS.sets, top: HEAD + 494, height: 88 };
  const height = Math.max(HEAD + row * ROW + 8, daily.top + daily.height + 12);
  const store = {
    ...COLUMNS.store,
    top: HEAD + (Math.max(row * ROW, 200) - 184) / 2,
    height: 184,
  };
  return { rows, sets, split, daily, store, height };
}

const middleOf = ({ top, height }: Place) => top + height / 2;
const CORNER = 12;

/** From the right side of a card to the left side of another, turning at `turn`. */
export function wire(from: Place, to: Place, turn = (from.left + from.width + to.left) / 2) {
  const [x1, y1] = [from.left + from.width, middleOf(from)];
  const [x2, y2] = [to.left, middleOf(to)];
  if (Math.abs(y2 - y1) < 1) return `M${x1} ${y1}H${x2}`;
  const corner = Math.min(CORNER, Math.abs(y2 - y1) / 2);
  const way = y2 > y1 ? corner : -corner;
  return [
    `M${x1} ${y1}H${turn - corner}`,
    `Q${turn} ${y1} ${turn} ${y1 + way}V${y2 - way}`,
    `Q${turn} ${y2} ${turn + corner} ${y2}H${x2}`,
  ].join('');
}

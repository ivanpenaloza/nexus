import { useState } from 'react';

import { SERIES } from '../../theme/chart-colors';
import { isMoving } from '../hooks';

import type { Training } from '../types';

export const MOST_CHOSEN = SERIES.length;
const AT_FIRST = 4;

/** Keeps the place, and so the colour, of each one that stays; the new ones take the free places. */
export function placeAll(places: (string | null)[], wanted: string[]): (string | null)[] {
  const next = places.map((key) => (key !== null && wanted.includes(key) ? key : null));
  for (const key of wanted) {
    if (next.includes(key)) continue;
    const free = next.indexOf(null);
    if (free >= 0) next[free] = key;
    else if (next.length < MOST_CHOSEN) next.push(key);
  }
  return next;
}

const canBeCompared = (training: Training) =>
  isMoving(training) || training.validation.auc !== undefined;

export type Chosen = {
  /** The trainings being compared, newest first, each with its colour. */
  trainings: (Training & { color: string })[];
  colorOf: (key: string) => string | undefined;
  canChoose: (training: Training) => boolean;
  toggle: (key: string) => void;
};

/** Which trainings are compared. Until the person chooses, the newest ones. */
export function useChosen(all: Training[]): Chosen {
  const able = all.filter(canBeCompared);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [places, setPlaces] = useState<(string | null)[]>([]);

  const wanted = (picked ?? able.slice(0, AT_FIRST).map((t) => t.key)).filter((key) =>
    able.some((t) => t.key === key)
  );
  const next = placeAll(places, wanted);
  if (next.join('|') !== places.join('|')) setPlaces(next);

  const colorOf = (key: string) => SERIES[next.indexOf(key)] as string | undefined;
  return {
    trainings: able.flatMap((t) => {
      const color = colorOf(t.key);
      return color ? [{ ...t, color }] : [];
    }),
    colorOf,
    canChoose: (training) =>
      canBeCompared(training) && (wanted.includes(training.key) || wanted.length < MOST_CHOSEN),
    toggle: (key) =>
      setPicked(wanted.includes(key) ? wanted.filter((one) => one !== key) : [...wanted, key]),
  };
}

import { useState } from 'react';

import type { Trainings } from '../types';

/**
 * Whether the next training is a long one. It is said for one training of one model: it goes
 * away once that training starts, and another model never finds it said.
 */
export function useLong(project: string, model: string, found: Trainings | undefined) {
  const here = `${project}/${model}`;
  const [saidFor, setSaidFor] = useState<string | null>(null);
  const isOffered = found?.long?.offered ?? false;
  return {
    isOffered,
    isLong: isOffered && saidFor === here,
    say: (isLong: boolean) => setSaidFor(isLong ? here : null),
  };
}

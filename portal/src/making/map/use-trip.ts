import { useEffect, useState } from 'react';

import { TRIPS } from './parts';

import type { TripName } from './parts';

const STEP_MS = 2600;

type Trip = { name: TripName; at: number; isPlaying: boolean };

/** Follows a process step by step, alone or as the person asks. */
export function useTrip() {
  const [trip, setTrip] = useState<Trip | null>(null);
  const steps = trip ? TRIPS[trip.name].steps : [];
  const isPlaying = trip?.isPlaying ?? false;

  useEffect(() => {
    if (!isPlaying) return;
    const turn = setInterval(
      () =>
        setTrip((now) => {
          if (!now) return now;
          const last = TRIPS[now.name].steps.length - 1;
          return now.at >= last ? { ...now, isPlaying: false } : { ...now, at: now.at + 1 };
        }),
      STEP_MS
    );
    return () => clearInterval(turn);
  }, [isPlaying]);

  const go = (at: number) => setTrip((now) => now && { ...now, at, isPlaying: false });
  return {
    name: trip?.name,
    step: trip ? steps[trip.at] : undefined,
    at: trip?.at ?? 0,
    count: steps.length,
    isPlaying,
    start: (name: TripName) => setTrip({ name, at: 0, isPlaying: false }),
    leave: () => setTrip(null),
    next: () => go((trip?.at ?? 0) + 1),
    back: () => go((trip?.at ?? 0) - 1),
    stop: () => go(trip?.at ?? 0),
    play: () =>
      setTrip(
        (now) => now && { ...now, at: now.at >= steps.length - 1 ? 0 : now.at, isPlaying: true }
      ),
  };
}

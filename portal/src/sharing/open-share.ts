import { createContext, useContext } from 'react';

import type { SharedThing } from '../api/types';

/** The name that the project of a share has in the addresses of its pages. */
export const SHARED_PROJECT = 'shared';
const ROOT = `/p/${SHARED_PROJECT}`;

export type OpenShare = SharedThing & {
  /** The page of what was shared, where the visitor starts. */
  home: string;
  /** Whether a page of the portal is part of it. The API decides what can really be read. */
  canOpen: (to: string) => boolean;
};

export const pathOf = (to: string) => to.split(/[?#]/)[0];

function homeOf({ kind, id, model, view }: SharedThing): string {
  switch (kind) {
    case 'project':
      return ROOT;
    case 'model':
      return `${ROOT}/models/${model}`;
    case 'evaluation':
      return `${ROOT}/evaluations/${id}`;
    case 'comparison':
      return `${ROOT}/compare?saved=${id}`;
    case 'map':
      return `${ROOT}/map?${new URLSearchParams(view)}`;
  }
}

export function toOpenShare(thing: SharedThing): OpenShare {
  const home = homeOf(thing);
  const pages = {
    project: [ROOT, `${ROOT}/models/[^/]+(/runs)?`, `${ROOT}/evaluations/\\d+`, `${ROOT}/compare`],
    model: [`${ROOT}/models/${thing.model}(/runs)?`, `${ROOT}/evaluations/\\d+`, `${ROOT}/compare`],
    evaluation: [pathOf(home)],
    comparison: [pathOf(home)],
    map: [pathOf(home)],
  }[thing.kind];
  const inside = new RegExp(`^(${pages.join('|')})/?$`);
  return { ...thing, home, canOpen: (to) => inside.test(pathOf(to)) };
}

const OpenShareContext = createContext<OpenShare | undefined>(undefined);
export const OpenShareProvider = OpenShareContext.Provider;

/** The share that is open, or nothing when a person is in their own Nexus. */
export const useOpenShare = () => useContext(OpenShareContext);

/** Says whether a link leads somewhere for whoever is looking. Always, outside a share. */
export function useCanOpen(): (to: string) => boolean {
  const share = useOpenShare();
  return share ? share.canOpen : () => true;
}

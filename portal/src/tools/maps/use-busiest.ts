import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useApi } from '../../api/api-context';

import type { Hexagon, Hexagons } from '../../api/types';
import type { Bounds } from './geometry';

const LEVEL = 1; // hexagons of 4 km: about the middle of a city

export const viewQuery = ([west, south, east, north]: Bounds) =>
  `west=${west}&south=${south}&east=${east}&north=${north}`;

/** Finds the hexagon with most records in a state, to know where to open the streets. */
export function useBusiest(project: string, evaluation: number | undefined) {
  const { api } = useApi();
  const client = useQueryClient();
  return useCallback(
    async (state: string, bounds: Bounds): Promise<Hexagon | undefined> => {
      if (evaluation === undefined) return undefined;
      const view = viewQuery(bounds);
      const found = await client.fetchQuery({
        queryKey: ['projects', project, 'hexagons', evaluation, LEVEL, view],
        queryFn: () =>
          api.get<Hexagons>(
            `/projects/${project}/evaluations/${evaluation}/hexagons?${view}&level=${LEVEL}`
          ),
        staleTime: Infinity,
      });
      // The API answers with the fullest first. The rectangle also holds places of other states.
      return found.hexagons.find((h) => h.municipality?.startsWith(state));
    },
    [api, client, project, evaluation]
  );
}

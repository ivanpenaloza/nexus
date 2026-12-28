import { useQueries } from '@tanstack/react-query';

import { useApi } from '../../api/api-context';
import { isMoving } from '../hooks';

import type { TrainingDetail } from '../types';

/** Several trainings with their curves, in the order given. The same copies as `useTraining`. */
export function useDetails(project: string, model: string, keys: string[]) {
  const { api } = useApi();
  return useQueries({
    queries: keys.map((key) => ({
      queryKey: ['making', project, model, 'training', key],
      queryFn: () =>
        api.get<TrainingDetail>(`/projects/${project}/models/${model}/trainings/${key}`),
      refetchInterval: ({ state }: { state: { data?: TrainingDetail } }) =>
        state.data && isMoving(state.data) ? 1000 : (false as const),
    })),
  });
}

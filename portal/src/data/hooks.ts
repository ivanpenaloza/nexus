import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { useApi } from '../api/api-context';

import type {
  FirstIdea,
  Records,
  Rules,
  SharedTableIn,
  Split,
  TableDetail,
  Tables,
  TrainingSetIn,
} from './types';

const LIVE_MS = 2500;

const at = (project: string) => `/projects/${project}/datasets`;
const tableAt = (project: string, table: string) => `${at(project)}/${table}`;

// Every key starts with 'data' and the project, so that a change refreshes all of them at once.

/** Every table of a project. It asks again while one is being cleaned or made. */
export function useTables(project: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['data', project, 'tables'],
    queryFn: () => api.get<Tables>(at(project)),
    refetchInterval: ({ state }) =>
      state.data?.tables.some((table) => table.state === 'moving') ? LIVE_MS : false,
  });
}

export function useTable(project: string, table: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['data', project, 'table', table],
    queryFn: () => api.get<TableDetail>(tableAt(project, table)),
    refetchInterval: ({ state }) => (state.data?.state === 'moving' ? LIVE_MS : false),
  });
}

/** Several tables with their rules, for the forms that choose columns. */
export function useTableDetails(project: string, tables: string[]) {
  const { api } = useApi();
  return useQueries({
    queries: tables.map((table) => ({
      queryKey: ['data', project, 'table', table],
      queryFn: () => api.get<TableDetail>(tableAt(project, table)),
    })),
    combine: (all) => ({
      data: all.flatMap(({ data }) => data ?? []),
      isPending: all.some((one) => one.isPending),
      error: all.find((one) => one.error)?.error,
    }),
  });
}

export type RecordsWanted = {
  number: number;
  layer: 'quarantine' | 'silver' | 'gold' | 'training';
  split?: Split;
};

/** The first rows of a version. Only for editors: they are single records. */
export function useRecords(project: string, table: string, wanted: RecordsWanted) {
  const { api } = useApi();
  const { number, layer, split } = wanted;
  const query = new URLSearchParams({ layer, ...(split && { split }) });
  return useQuery({
    queryKey: ['data', project, 'records', table, number, layer, split],
    queryFn: () =>
      api.get<Records>(`${tableAt(project, table)}/versions/${number}/records?${query}`),
    placeholderData: keepPreviousData,
    // A version never changes, and each time it opens is written in the activity.
    staleTime: Infinity,
  });
}

/** A change in the data; afterwards the tables and the pipelines are asked for again. */
function useChange<Input, Output>(
  project: string,
  change: (api: ReturnType<typeof useApi>['api'], input: Input) => Promise<Output>
) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) => change(api, input),
    onSettled: () => {
      for (const queryKey of [
        ['data', project, 'tables'],
        ['data', project, 'table'],
        ['pipelines'],
        ['projects', project, 'activity'],
      ]) {
        void client.invalidateQueries({ queryKey });
      }
    },
  });
}

/** What the columns of a file seem to be. Nothing of it is kept. */
export function useLookAtFile(project: string) {
  const { api } = useApi();
  return useMutation({
    mutationFn: (file: File) => api.upload<FirstIdea>(`${at(project)}/look`, file),
  });
}

export const useCreateTable = (project: string) =>
  useChange<{ name: string; description: string; rules: Rules }, TableDetail>(
    project,
    (api, body) => api.send('POST', at(project), body)
  );

export const useUploadVersion = (project: string) =>
  useChange<{ table: string; file: File }, TableDetail>(project, (api, { table, file }) =>
    api.upload(`${tableAt(project, table)}/versions`, file)
  );

/** The same file as a new version, with the rules that the table has now. */
export const useNewRulesOn = (project: string) =>
  useChange<{ table: string; number: number }, TableDetail>(project, (api, { table, number }) =>
    api.send('POST', `${tableAt(project, table)}/versions/${number}/again`)
  );

export const useChangeRules = (project: string) =>
  useChange<{ table: string; rules: Rules }, TableDetail>(project, (api, { table, rules }) =>
    api.send('PUT', `${tableAt(project, table)}/rules`, rules)
  );

export const useCreateGoldTable = (project: string) =>
  useChange<SharedTableIn, TableDetail>(project, (api, body) =>
    api.send('POST', `/projects/${project}/shared-tables`, body)
  );

export const usePrepareTrainingSet = (project: string) =>
  useChange<TrainingSetIn, TableDetail>(project, (api, body) =>
    api.send('POST', `/projects/${project}/training-sets`, body)
  );

import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from '../api/api-context';

import type { ApiClient } from '../api/client';
import type { TableDetail } from '../data/types';
import type {
  CustomerScore,
  FilesState,
  ModelKind,
  Production,
  Scoring,
  SharedTableChange,
  System,
  Training,
  TrainingDetail,
  Trainings,
  Unsaved,
  VsCodeEntrance,
  Workspace,
} from './types';

const LIVE_MS = 700;
const LIST_MS = 2500;
const MOVING = ['waiting', 'checking', 'training'];

export const isMoving = (training: Pick<Training, 'state'>) => MOVING.includes(training.state);

const at = (project: string, model: string) => `/projects/${project}/models/${model}`;

// Every key starts with 'making' and the project, so that a change refreshes all of them at once.

export function useWorkspace(project: string, model: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['making', project, model, 'workspace'],
    queryFn: () => api.get<Workspace>(`${at(project, model)}/workspace`),
    staleTime: Infinity, // what the person is writing is never replaced by a second reading
  });
}

/** How the files are, without their text. While VS Code is open it is asked again and again. */
export function useFilesState(project: string, model: string, isLive = false) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['making', project, model, 'state'],
    queryFn: () => api.get<FilesState>(`${at(project, model)}/workspace/state`),
    refetchInterval: isLive ? LIST_MS : false,
  });
}

export function useTrainings(project: string, model: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['making', project, model, 'trainings'],
    queryFn: () => api.get<Trainings>(`${at(project, model)}/trainings`),
    refetchInterval: ({ state }) => (state.data?.trainings.some(isMoving) ? LIST_MS : false),
  });
}

/** One training, while it learns too. */
export function useTraining(project: string, model: string, key: string | undefined) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['making', project, model, 'training', key],
    queryFn: () => api.get<TrainingDetail>(`${at(project, model)}/trainings/${key}`),
    enabled: key !== undefined,
    refetchInterval: ({ state }) =>
      state.data && (isMoving(state.data) || state.data.making?.state === 'running')
        ? LIVE_MS
        : false,
  });
}

export function useProduction(project: string, model: string, version?: number) {
  const { api } = useApi();
  const about = version === undefined ? '' : `?version=${version}`;
  return useQuery({
    queryKey: ['making', project, model, 'production', version],
    queryFn: () => api.get<Production>(`${at(project, model)}/production${about}`),
    refetchInterval: ({ state }) =>
      state.data?.scorings.some((one) => one.state === 'waiting' || one.state === 'running')
        ? LIST_MS
        : false,
  });
}

export function useSystem(project: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['making', project, 'system'],
    queryFn: () => api.get<System>(`/projects/${project}/system`),
  });
}

/** A change; afterwards everything that it can touch is asked for again. */
function useChange<In, Out>(project: string, run: (api: ApiClient, body: In) => Promise<Out>) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: In) => run(api, body),
    onSettled: () => {
      const isWorkspace = (key: readonly unknown[]) => key[3] === 'workspace';
      void client.invalidateQueries({
        queryKey: ['making', project],
        predicate: ({ queryKey }) => !isWorkspace(queryKey),
      });
      for (const queryKey of [['data', project], ['pipelines'], ['projects', project]]) {
        void client.invalidateQueries({ queryKey });
      }
    },
  });
}

/** A change of the files that answers with all of them. */
function useFilesChange<In>(
  project: string,
  model: string,
  run: (api: ApiClient, path: string, body: In) => Promise<Workspace>
) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: In) => run(api, `${at(project, model)}/workspace`, body),
    onSuccess: (files) => {
      client.setQueryData(['making', project, model, 'workspace'], files);
      void client.invalidateQueries({ queryKey: ['making', project, model, 'state'] });
    },
  });
}

export const useCreateFiles = (project: string, model: string) =>
  useFilesChange<void>(project, model, (api, path) => api.send('POST', path));

/** Saves one file. `version` is the one it was read with, or null for a new file. */
export function useSaveFile(project: string, model: string) {
  const { api } = useApi();
  return useMutation({
    mutationFn: (file: { path: string; text: string; version: number | null }) =>
      api.send<{
        path: string;
        version: number;
        kind: Workspace['kind'];
        train_file: string | null;
        why_not: string | null;
      }>('PUT', `${at(project, model)}/workspace/file`, file),
  });
}

export const useNewFolder = (project: string, model: string) =>
  useFilesChange<{ path: string }>(project, model, (api, path, body) =>
    api.send('POST', `${path}/folder`, body)
  );

/** Another name or another folder, for a file or a folder with what is inside. */
export const useMove = (project: string, model: string) =>
  useFilesChange<{ path: string; to: string }>(project, model, (api, path, body) =>
    api.send('POST', `${path}/move`, body)
  );

export const useRemove = (project: string, model: string) =>
  useFilesChange<{ path: string }>(project, model, (api, path, body) =>
    api.send('POST', `${path}/remove`, body)
  );

/** Brings back the files as they were: `undo` of a workspace. */
export const useRestore = (project: string, model: string) =>
  useFilesChange<{ code: string }>(project, model, (api, path, body) =>
    api.send('POST', `${path}/restore`, body)
  );

/** Leaves VS Code ready with the files of the model. What is saved there changes them. */
export function useOpenVsCode(project: string, model: string) {
  const { api } = useApi();
  const client = useQueryClient();
  // What was read before is old as soon as VS Code writes, so whoever needs it reads it again.
  useEffect(() => {
    const isOld = () =>
      void client.invalidateQueries({
        queryKey: ['making', project, model, 'workspace'],
        refetchType: 'none',
      });
    isOld();
    return isOld;
  }, [client, project, model]);
  return useMutation({
    mutationFn: (unsaved: Unsaved[]) =>
      api.send<VsCodeEntrance>('POST', `${at(project, model)}/vscode`, { unsaved }),
  });
}

/** Trees or a neural network: writes nexus.yaml again, with the same data and limits. */
export const useSetKind = (project: string, model: string) =>
  useFilesChange<{ kind: ModelKind }>(project, model, (api, path, body) =>
    api.send('POST', `${path}/kind`, body)
  );

/** The files exactly as they were in a training. `undo` brings back those of now. */
export const useOpenCode = (project: string, model: string) =>
  useFilesChange<{ training: string }>(project, model, (api, path, { training }) =>
    api.send('POST', path.replace(/workspace$/, `trainings/${training}/open-code`))
  );

export const useTrain = (project: string, model: string) =>
  useChange<{ long: boolean }, TrainingDetail>(project, (api, { long }) =>
    api.send('POST', `${at(project, model)}/trainings`, long ? { long } : undefined)
  );

export const useStopTraining = (project: string, model: string) =>
  useChange<{ training: string }, TrainingDetail>(project, (api, { training }) =>
    api.send('POST', `${at(project, model)}/trainings/${training}/stop`)
  );

export const useMakeVersion = (project: string, model: string) =>
  useChange<{ training: string; notes: string }, TrainingDetail>(
    project,
    (api, { training, notes }) =>
      api.send('POST', `${at(project, model)}/trainings/${training}/version`, { notes })
  );

/** Asks an owner of the project, by email, to put a version in production. */
export const useAskForProduction = (project: string, model: string) =>
  useChange<{ version: number; owner: string }, Production>(project, (api, { version, owner }) =>
    api.send('POST', `${at(project, model)}/versions/${version}/ask`, { owner })
  );

/** Scores every customer now, with the newest day of the features. */
export const useScoreNow = (project: string, model: string) =>
  useChange<{ version: number }, Scoring>(project, (api, body) =>
    api.send('POST', `${at(project, model)}/scorings`, body)
  );

export function useScoreCustomer(project: string, model: string) {
  const { api } = useApi();
  return useMutation({
    mutationFn: (body: { customer: string; version: number }) =>
      api.send<CustomerScore>('POST', `${at(project, model)}/score`, body),
  });
}

/** The code of one customer that exists, to try with. */
export function useSomeCustomer(project: string, model: string) {
  const { api } = useApi();
  return useMutation({
    mutationFn: (body: { version: number }) =>
      api.send<{ customer: string }>('POST', `${at(project, model)}/score/some-customer`, body),
  });
}

export const useChangeGoldTable = (project: string) =>
  useChange<{ table: string; change: SharedTableChange }, TableDetail>(
    project,
    (api, { table, change }) =>
      api.send('PUT', `/projects/${project}/shared-tables/${table}`, change)
  );

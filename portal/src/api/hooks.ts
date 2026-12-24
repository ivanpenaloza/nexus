import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from './api-context';

import type {
  Activity,
  Evaluation,
  EvaluationDetail,
  Health,
  Member,
  Model,
  ModelType,
  ModelVersion,
  NewEvaluation,
  Places,
  Project,
  Role,
  Stage,
  Upload,
} from './types';

const UNFINISHED = ['queued', 'running'];
const POLL_MS = 1500;

export function useCatalog() {
  const { api } = useApi();
  return useQuery({
    queryKey: ['catalog'],
    queryFn: () => api.get<ModelType[]>('/catalog'),
    staleTime: Infinity,
  });
}

/** Which installation this is: local, dev or production. */
export function useEnvironment() {
  const { api } = useApi();
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => api.get<Health>('/health'),
    staleTime: Infinity,
  });
  return health.data?.environment;
}

export function useProjects() {
  const { api } = useApi();
  return useQuery({ queryKey: ['projects'], queryFn: () => api.get<Project[]>('/projects') });
}

export function useProject(project: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project],
    queryFn: () => api.get<Project>(`/projects/${project}`),
  });
}

export function useCreateProject() {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { key: string; name: string; description: string }) =>
      api.send<Project>('POST', '/projects', body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects'] }),
  });
}

export function useMembers(project: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'members'],
    queryFn: () => api.get<Member[]>(`/projects/${project}/members`),
  });
}

export function useSetMember(project: string) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { user: string; role: Role }) =>
      api.send<Member>('PUT', `/projects/${project}/members`, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects', project] }),
  });
}

export function useRemoveMember(project: string) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (user: string) =>
      api.send<void>('DELETE', `/projects/${project}/members/${encodeURIComponent(user)}`),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects', project] }),
  });
}

export function useModels(project: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'models'],
    queryFn: () => api.get<Model[]>(`/projects/${project}/models`),
  });
}

export function useModel(project: string, model: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'models', model],
    queryFn: () => api.get<Model>(`/projects/${project}/models/${model}`),
  });
}

export function useRegisterModel(project: string) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { key: string; name: string; model_type: string; description: string }) =>
      api.send<Model>('POST', `/projects/${project}/models`, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects', project] }),
  });
}

export function useAddVersion(project: string, model: string) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (notes: string) =>
      api.send<ModelVersion>('POST', `/projects/${project}/models/${model}/versions`, { notes }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects', project] }),
  });
}

export function useSetStage(project: string, model: string) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ version, stage }: { version: number; stage: Stage }) =>
      api.send<ModelVersion>(
        'PUT',
        `/projects/${project}/models/${model}/versions/${version}/stage`,
        { stage }
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects', project] }),
  });
}

export function useUploadFile(project: string) {
  const { api } = useApi();
  return useMutation({
    mutationFn: (file: File) => api.upload<Upload>(`/projects/${project}/uploads`, file),
  });
}

export function useEvaluations(project: string, model?: string) {
  const { api } = useApi();
  const query = model ? `?model=${encodeURIComponent(model)}` : '';
  return useQuery({
    queryKey: ['projects', project, 'evaluations', model ?? 'all'],
    queryFn: () => api.get<Evaluation[]>(`/projects/${project}/evaluations${query}`),
    // Keep asking while any evaluation is still running.
    refetchInterval: (state) =>
      state.state.data?.some((e) => UNFINISHED.includes(e.status)) ? POLL_MS : false,
  });
}

export function useEvaluation(project: string, id: number) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'evaluation', id],
    queryFn: () => api.get<EvaluationDetail>(`/projects/${project}/evaluations/${id}`),
    refetchInterval: (state) =>
      state.state.data && UNFINISHED.includes(state.state.data.status) ? POLL_MS : false,
  });
}

/** The KPIs by state of several models, in the order of the given keys. */
export function usePlaces(project: string, models: string[]) {
  const { api } = useApi();
  return useQueries({
    queries: models.map((model) => ({
      queryKey: ['projects', project, 'models', model, 'places'],
      queryFn: () => api.get<Places>(`/projects/${project}/models/${model}/places`),
    })),
  });
}

export function useStartEvaluation(project: string) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: NewEvaluation) =>
      api.send<Evaluation>('POST', `/projects/${project}/evaluations`, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects', project] }),
  });
}

export function useActivity(project: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'activity'],
    queryFn: () => api.get<Activity[]>(`/projects/${project}/activity`),
  });
}

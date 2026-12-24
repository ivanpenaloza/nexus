import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { useApi } from './api-context';

import type {
  Activity,
  AreaShape,
  Borders,
  Evaluation,
  EvaluationDetail,
  Health,
  Hexagons,
  Member,
  Model,
  ModelType,
  ModelVersion,
  Municipality,
  NewEvaluation,
  PlaceNumbers,
  Places,
  Project,
  Records,
  Role,
  SavedAreaNumbers,
  Stage,
  StateBorders,
  Tool,
  ToolChange,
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

// --- Maps -----------------------------------------------------------------------------

export function useTools(project: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'tools'],
    queryFn: () => api.get<Tool[]>(`/projects/${project}/tools`),
  });
}

/** Adds, changes and removes the maps of a project. */
export function useToolChanges(project: string) {
  const { api } = useApi();
  const client = useQueryClient();
  const tools = `/projects/${project}/tools`;
  const key = ['projects', project, 'tools'];
  const onSuccess = () =>
    client.invalidateQueries({ queryKey: ['projects', project, 'activity'], exact: true });
  const add = useMutation({
    mutationFn: (body: Pick<Tool, 'kind' | 'name' | 'settings'>) =>
      api.send<Tool>('POST', tools, body),
    onSuccess: (tool) => {
      client.setQueryData<Tool[]>(key, (all) => [...(all ?? []), tool]);
      return onSuccess();
    },
  });
  const change = useMutation({
    mutationFn: ({ id, ...body }: ToolChange & { id: number }) =>
      api.send<Tool>('PATCH', `${tools}/${id}`, body),
    onSuccess: (tool) => {
      client.setQueryData<Tool[]>(key, (all) => all?.map((t) => (t.id === tool.id ? tool : t)));
      return onSuccess();
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.send<void>('DELETE', `${tools}/${id}`),
    onSuccess: (_, id) => {
      client.setQueryData<Tool[]>(key, (all) => all?.filter((t) => t.id !== id));
      return onSuccess();
    },
  });
  return { add, change, remove };
}

export function useStateBorders() {
  const { api } = useApi();
  return useQuery({
    queryKey: ['borders', 'states'],
    queryFn: () => api.get<Borders>('/borders/states'),
    staleTime: Infinity,
  });
}

export function useMunicipalityBorders(state: string | undefined) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['borders', state],
    queryFn: () => api.get<StateBorders>(`/borders/states/${state}`),
    enabled: state !== undefined,
    staleTime: Infinity,
  });
}

/** The name of every municipality by its five-digit code. */
export function useMunicipalityNames() {
  const { api } = useApi();
  return useQuery({
    queryKey: ['borders', 'names'],
    queryFn: () => api.get<Record<string, string>>('/borders/names'),
    staleTime: Infinity,
  });
}

// A finished evaluation never changes, so its numbers are asked for once.
const FINISHED = { staleTime: Infinity, placeholderData: keepPreviousData };

export function useMunicipalities(
  project: string,
  evaluation: number | undefined,
  state: string | undefined
) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'municipalities', evaluation, state],
    queryFn: () =>
      api.get<Municipality[]>(
        `/projects/${project}/evaluations/${evaluation}/municipalities?state=${state}`
      ),
    enabled: evaluation !== undefined && state !== undefined,
    staleTime: Infinity,
  });
}

export function useHexagons(
  project: string,
  evaluation: number | undefined,
  view: string | undefined,
  level: number
) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'hexagons', evaluation, level, view],
    queryFn: () =>
      api.get<Hexagons>(
        `/projects/${project}/evaluations/${evaluation}/hexagons?${view}&level=${level}`
      ),
    enabled: evaluation !== undefined && view !== undefined,
    ...FINISHED,
  });
}

/** Single records in view. Only for editors; opening them is written in the activity log. */
export function useRecords(
  project: string,
  evaluation: number | undefined,
  view: string | undefined
) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'records', evaluation, view],
    queryFn: () =>
      api.get<Records>(`/projects/${project}/evaluations/${evaluation}/records?${view}`),
    enabled: evaluation !== undefined && view !== undefined,
    ...FINISHED,
  });
}

/** The numbers of an area that is being drawn. */
export function useAreaNumbers(
  project: string,
  evaluation: number | undefined,
  shape: AreaShape | undefined
) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'area', evaluation, shape],
    queryFn: () =>
      api.send<PlaceNumbers | null>(
        'POST',
        `/projects/${project}/evaluations/${evaluation}/area`,
        shape
      ),
    enabled: evaluation !== undefined && shape !== undefined,
    ...FINISHED,
  });
}

/** The numbers of the areas saved in a map. */
export function useSavedAreas(project: string, tool: Tool, evaluation: number | undefined) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'areas', tool.id, evaluation, tool.settings.areas],
    queryFn: () =>
      api.get<SavedAreaNumbers[]>(
        `/projects/${project}/tools/${tool.id}/areas?evaluation=${evaluation}`
      ),
    enabled: evaluation !== undefined && tool.settings.areas.length > 0,
    ...FINISHED,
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

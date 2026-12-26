import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from '../api/api-context';

import type {
  BlockDetail,
  BlockLog,
  Engine,
  NewPipeline,
  PastDays,
  PastJob,
  PastPreview,
  Pipeline,
  PipelineChoices,
  PipelineDetail,
  Pipelines,
  RunDetail,
  RunPage,
  RunState,
  Schedule,
  ScheduleCheck,
  TablePreview,
} from './types';

const LIVE_MS = 2000;
const QUIET_MS = 10_000;

export const isUnfinished = (state: RunState) =>
  state === 'requested' || state === 'queued' || state === 'running';

const at = (project: string, pipeline: string) => `/projects/${project}/pipelines/${pipeline}`;
const runAt = (project: string, pipeline: string, run: number) =>
  `${at(project, pipeline)}/runs/${run}`;

// Every key starts with 'pipelines', so that an action refreshes all of them at once.

/** Every pipeline of the projects the person is in. */
export function usePipelines() {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'list'],
    queryFn: () => api.get<Pipelines>('/pipelines'),
    refetchInterval: ({ state }) =>
      state.data?.pipelines.some((p) => p.last_run && isUnfinished(p.last_run.state))
        ? LIVE_MS
        : QUIET_MS,
  });
}

export function usePipeline(project: string, pipeline: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'one', project, pipeline],
    queryFn: () => api.get<PipelineDetail>(at(project, pipeline)),
    enabled: Boolean(project && pipeline),
    refetchInterval: ({ state }) =>
      state.data?.last_run && isUnfinished(state.data.last_run.state) ? LIVE_MS : QUIET_MS,
  });
}

/** The newest runs, oldest first. */
export function useRuns(project: string, pipeline: string, limit = 30) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'runs', project, pipeline, limit],
    queryFn: () => api.get<RunPage>(`${at(project, pipeline)}/runs?limit=${limit}`),
    enabled: Boolean(project && pipeline),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      state.data?.runs.some((run) => isUnfinished(run.state)) ? LIVE_MS : QUIET_MS,
  });
}

export function useRun(project: string, pipeline: string, run: number | undefined) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'run', project, pipeline, run],
    queryFn: () => api.get<RunDetail>(runAt(project, pipeline, run!)),
    enabled: run !== undefined,
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      state.data && isUnfinished(state.data.state) ? LIVE_MS : QUIET_MS,
  });
}

/** Without `attempt`, the newest try. */
export function useBlock(
  project: string,
  pipeline: string,
  run: number,
  block: string,
  attempt?: number
) {
  const { api } = useApi();
  const query = attempt ? `?attempt=${attempt}` : '';
  return useQuery({
    queryKey: ['pipelines', 'block', project, pipeline, run, block, attempt],
    queryFn: () => api.get<BlockDetail>(`${runAt(project, pipeline, run)}/blocks/${block}${query}`),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      state.data && isUnfinished(state.data.run.state) ? LIVE_MS : false,
  });
}

export function useBlockLog(
  project: string,
  pipeline: string,
  run: number,
  block: string,
  attempt: number | undefined,
  withAirflow: boolean
) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'log', project, pipeline, run, block, attempt, withAirflow],
    queryFn: () =>
      api.get<BlockLog>(
        `${runAt(project, pipeline, run)}/blocks/${block}/log?attempt=${attempt}&with_engine=${withAirflow}`
      ),
    enabled: attempt !== undefined && attempt > 0,
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => (state.data?.is_finished === false ? LIVE_MS : false),
  });
}

/** The first rows of a table a block wrote. Only for editors: they are single records. */
export function useBlockTable(
  project: string,
  pipeline: string,
  run: number,
  block: string,
  output: string | undefined
) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'table', project, pipeline, run, block, output],
    queryFn: () =>
      api.get<TablePreview>(
        `${runAt(project, pipeline, run)}/blocks/${block}/table?output=${output}`
      ),
    enabled: output !== undefined,
    staleTime: Infinity,
  });
}

/** Everything that ran, was missed or will run between two days, both included. */
export function useSchedule(first: string, last: string) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'schedule', first, last],
    queryFn: () => api.get<Schedule>(`/schedule?first=${first}&last=${last}`),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      state.data?.items.some((item) => item.state !== 'planned' && isUnfinished(item.state))
        ? LIVE_MS
        : QUIET_MS,
  });
}

export function usePastJobs() {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'past-jobs'],
    queryFn: () => api.get<PastJob[]>('/past-jobs'),
    refetchInterval: ({ state }) =>
      state.data?.some((job) => job.state === 'running') ? LIVE_MS : QUIET_MS,
  });
}

export function useEngine() {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'engine'],
    queryFn: () => api.get<Engine>('/engine'),
    refetchInterval: LIVE_MS,
  });
}

export function usePipelineChoices(project: string | undefined) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'choices', project],
    queryFn: () => api.get<PipelineChoices>(`/projects/${project}/pipeline-choices`),
    enabled: Boolean(project),
  });
}

/** Reads five cron fields and says them in words, with the next times. */
export function useScheduleCheck(schedule: string | null) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['schedule-check', schedule],
    queryFn: () =>
      api.get<ScheduleCheck>(`/schedule-check?schedule=${encodeURIComponent(schedule!)}`),
    enabled: Boolean(schedule),
    placeholderData: keepPreviousData,
  });
}

export function usePastPreview(project: string, pipeline: string, days: PastDays | undefined) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['pipelines', 'past-preview', project, pipeline, days],
    queryFn: () =>
      api.get<PastPreview>(
        `${at(project, pipeline)}/past-days?first=${days!.first}&last=${days!.last}&which=${days!.which}`
      ),
    enabled: days !== undefined,
    placeholderData: keepPreviousData,
  });
}

/** An action that changes a pipeline or a run; afterwards everything is asked for again. */
function useAction<Input, Output>(
  path: (input: Input) => string,
  method: 'POST' | 'PUT',
  body: (input: Input) => unknown
) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) => api.send<Output>(method, path(input), body(input)),
    onSettled: () => client.invalidateQueries({ queryKey: ['pipelines'] }),
  });
}

type Of = { project: string; pipeline: string };
type OfRun = Of & { run: number };

/** `wanted: 'pausing'` lets the run that is going end first. */
export const useSetWanted = () =>
  useAction<Of & { wanted: 'on' | 'pausing' | 'paused' }, Pipeline>(
    (i) => `${at(i.project, i.pipeline)}/wanted`,
    'PUT',
    (i) => ({ wanted: i.wanted })
  );

export const useStartRun = () =>
  useAction<
    Of & { as_of: string; note: string; settings: Record<string, Record<string, unknown>> },
    RunDetail
  >(
    (i) => `${at(i.project, i.pipeline)}/runs`,
    'POST',
    (i) => ({ as_of: i.as_of, note: i.note, settings: i.settings })
  );

export const useRunPastDays = () =>
  useAction<Of & PastDays, PastJob>(
    (i) => `${at(i.project, i.pipeline)}/past-days`,
    'POST',
    (i) => ({ first: i.first, last: i.last, which: i.which })
  );

export const useSetPastJob = () =>
  useAction<{ id: number; state: 'running' | 'paused' | 'stopped' }, PastJob>(
    (i) => `/past-jobs/${i.id}`,
    'PUT',
    (i) => ({ state: i.state })
  );

export const useStopRun = () =>
  useAction<OfRun, RunDetail>(
    (i) => `${runAt(i.project, i.pipeline, i.run)}/stop`,
    'POST',
    () => ({})
  );

/**
 * Runs a block and all that come after it again; without `block`, the whole run. When Airflow no
 * longer has the run, the answer is a new run for the same day: look at its number.
 */
export const useRunAgain = () =>
  useAction<OfRun & { block?: string; note?: string }, RunDetail>(
    (i) => `${runAt(i.project, i.pipeline, i.run)}/again`,
    'POST',
    (i) => ({ block: i.block ?? null, note: i.note ?? '' })
  );

/** Without `block`, the whole run. `skipped` is only for a block that has not started. */
export const useMarkAs = () =>
  useAction<
    OfRun & { block?: string; state: 'succeeded' | 'failed' | 'skipped'; reason: string },
    RunDetail
  >(
    (i) => `${runAt(i.project, i.pipeline, i.run)}/mark`,
    'POST',
    (i) => ({ block: i.block ?? null, state: i.state, reason: i.reason })
  );

export const useCreatePipeline = () =>
  useAction<{ project: string; body: NewPipeline }, Pipeline>(
    (i) => `/projects/${i.project}/pipelines`,
    'POST',
    (i) => i.body
  );

/** Makes a new version of the pipeline, with the same blocks. */
export const useChangeSchedule = () =>
  useAction<Of & { schedule: string | null; finish_by: string | null }, Pipeline>(
    (i) => `${at(i.project, i.pipeline)}/schedule`,
    'PUT',
    (i) => ({ schedule: i.schedule, finish_by: i.finish_by })
  );

/** The present moment, again every second while something moves. */
export function useNow(isMoving: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isMoving) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isMoving]);
  return now;
}

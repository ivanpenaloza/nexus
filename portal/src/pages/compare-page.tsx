import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';

import { useApi } from '../api/api-context';
import { useComparison, useProject } from '../api/hooks';
import { Comparison } from '../compare/comparison';
import { MAX_RUNS, toRuns } from '../compare/runs';
import { EmptyState, Loading, PageHeader, Problem } from '../components/layout';
import { PrintButton } from '../print/print-button';
import { ShareButton } from '../sharing/share-button';
import { Trail } from '../shell/trail';
import { useProjectKey } from './use-project-key';

import type { EvaluationDetail } from '../api/types';

/** Evaluations side by side: some just chosen (`?ids=`) or a saved comparison (`?saved=`). */
export function ComparePage() {
  const projectKey = useProjectKey();
  const { api } = useApi();
  const project = useProject(projectKey);
  const [params, setParams] = useSearchParams();
  const savedId = Number(params.get('saved')) || undefined;
  const saved = useComparison(projectKey, savedId);
  const asked = savedId
    ? (saved.data?.settings.evaluations.join() ?? '')
    : (params.get('ids') ?? '');
  const ids = useMemo(
    () => [...new Set(asked.split(',').map(Number))].filter((id) => Number.isInteger(id) && id > 0),
    [asked]
  );
  const compared = ids.slice(0, MAX_RUNS);

  const { failed, evaluations } = useQueries({
    queries: compared.map((id) => ({
      queryKey: ['projects', projectKey, 'evaluation', id],
      queryFn: () => api.get<EvaluationDetail>(`/projects/${projectKey}/evaluations/${id}`),
    })),
    combine: (results) => ({
      failed: results.find((r) => r.error)?.error,
      evaluations: results.every((r) => r.data) ? results.flatMap((r) => r.data ?? []) : undefined,
    }),
  });
  const runs = useMemo(() => evaluations && toRuns(evaluations), [evaluations]);
  const error = (savedId && saved.error) || failed || project.error;
  const isLoading =
    (savedId !== undefined && !saved.data) || (ids.length >= 2 && !runs) || !project.data;

  return (
    <>
      <Trail
        steps={[
          { label: 'Projects', to: '/' },
          { label: project.data?.name ?? projectKey, to: `/p/${projectKey}?tab=evaluations` },
          { label: 'Compare' },
        ]}
      />
      <PageHeader
        title={saved.data?.name ?? 'Compare evaluations'}
        lead={
          ids.length > MAX_RUNS
            ? `Showing the first ${MAX_RUNS} of the ${ids.length} evaluations you chose.`
            : 'Point at an evaluation to follow it in every chart. Press it to hide it.'
        }
        actions={
          <>
            {runs && runs.length > 1 && <PrintButton />}
            {saved.data && (
              <ShareButton
                project={project.data}
                what={{
                  kind: 'comparison',
                  id: saved.data.id,
                  name: saved.data.name,
                  about: `${saved.data.settings.evaluations.length} evaluations`,
                }}
              />
            )}
          </>
        }
      />
      {error ? (
        <Problem error={error} />
      ) : isLoading ? (
        <Loading />
      ) : !runs || runs.length < 2 ? (
        <EmptyState title="Nothing to compare">
          In the Evaluations tab of the project, tick two or more finished ones and choose Compare.
        </EmptyState>
      ) : (
        <Comparison
          key={`${savedId}|${compared.join()}`}
          projectKey={projectKey}
          runs={runs}
          saved={saved.data}
          canEdit={project.data !== undefined && project.data.role !== 'viewer'}
          onSaved={(id) => setParams({ saved: String(id) }, { replace: true })}
        />
      )}
    </>
  );
}

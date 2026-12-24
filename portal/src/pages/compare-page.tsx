import { useQueries } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';

import { useApi } from '../api/api-context';
import { useProject } from '../api/hooks';
import { DataTable } from '../components/data-table';
import { formatCount, formatKpi } from '../components/format';
import { EmptyState, Loading, PageHeader, Problem } from '../components/layout';
import { TextLink } from '../components/text-link';
import { Trail } from '../shell/trail';
import { useProjectKey } from './use-project-key';

import type { EvaluationDetail, ReportKpi } from '../api/types';
import type { Column } from '../components/data-table';

type Row = { kpi: ReportKpi; values: (number | null)[] };

/** Index of the best value of a KPI, or nothing when fewer than two can be compared. */
function best(row: Row): number | undefined {
  const known = row.values.filter((v): v is number => v !== null);
  if (known.length < 2 || new Set(known).size === 1) return undefined;
  const target = row.kpi.higher_is_better ? Math.max(...known) : Math.min(...known);
  return row.values.indexOf(target);
}

export function ComparePage() {
  const projectKey = useProjectKey();
  const { api } = useApi();
  const project = useProject(projectKey);
  const [params] = useSearchParams();
  const ids = (params.get('ids') ?? '')
    .split(',')
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0);

  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['projects', projectKey, 'evaluation', id],
      queryFn: () => api.get<EvaluationDetail>(`/projects/${projectKey}/evaluations/${id}`),
    })),
  });
  const failed = results.find((r) => r.error);
  const evaluations = results.map((r) => r.data).filter((e): e is EvaluationDetail => Boolean(e));
  const ready = evaluations.length === ids.length && ids.length > 0;

  const rows: Row[] = ready
    ? (evaluations[0].report?.kpis ?? []).map((kpi) => ({
        kpi,
        values: evaluations.map(
          (e) => e.report?.kpis.find((k) => k.name === kpi.name)?.value ?? null
        ),
      }))
    : [];

  const columns: Column<Row>[] = [
    { header: 'KPI', cell: (row) => row.kpi.label },
    ...evaluations.map((evaluation, index) => ({
      header: `${evaluation.name}${evaluation.version ? ` (v${evaluation.version})` : ''}`,
      align: 'right' as const,
      cell: (row: Row) => {
        const text = formatKpi(row.values[index], row.kpi.unit);
        return best(row) === index ? <strong>{text} ★</strong> : text;
      },
    })),
  ];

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
        title="Compare evaluations"
        lead="The same KPIs side by side. A star marks the best value of each row."
      />
      {ids.length < 2 ? (
        <EmptyState title="Nothing to compare">
          Open a model, tick two or more finished evaluations and choose Compare.
        </EmptyState>
      ) : failed ? (
        <Problem error={failed.error} />
      ) : !ready ? (
        <Loading />
      ) : (
        <>
          <DataTable
            caption="KPIs side by side"
            columns={columns}
            rows={[...rows]}
            rowKey={(row) => row.kpi.name}
          />
          <p>
            Records:{' '}
            {evaluations.map((e, i) => (
              <span key={e.id}>
                {i > 0 && ' · '}
                <TextLink to={`/p/${projectKey}/evaluations/${e.id}`}>{e.name}</TextLink>{' '}
                {formatCount(e.report?.rows ?? 0)}
              </span>
            ))}
          </p>
        </>
      )}
    </>
  );
}

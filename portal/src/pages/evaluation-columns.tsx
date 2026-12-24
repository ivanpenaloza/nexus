import { formatDate, formatKpi } from '../components/format';
import { ChecksTag, StatusTag } from '../components/tags';
import { TextLink } from '../components/text-link';

import type { Evaluation } from '../api/types';
import type { Column } from '../components/data-table';

function Headline({ evaluation }: { evaluation: Evaluation }) {
  if (evaluation.status === 'failed') return <>{evaluation.error}</>;
  if (!evaluation.headline.length) return <>—</>;
  return (
    <>
      {evaluation.headline
        .map((kpi) => `${kpi.label} ${formatKpi(kpi.value, kpi.unit)}`)
        .join(' · ')}
    </>
  );
}

/** Columns of an evaluation list. `withModel` adds the model, for lists across models. */
export function evaluationColumns(project: string, withModel: boolean): Column<Evaluation>[] {
  return [
    {
      header: 'Evaluation',
      cell: (e) => <TextLink to={`/p/${project}/evaluations/${e.id}`}>{e.name}</TextLink>,
    },
    ...(withModel
      ? [
          {
            header: 'Model',
            cell: (e: Evaluation) => (
              <TextLink to={`/p/${project}/models/${e.model}`}>{e.model_name}</TextLink>
            ),
          },
        ]
      : []),
    { header: 'Version', cell: (e) => (e.version ? `v${e.version}` : '—'), narrow: true },
    { header: 'State', cell: (e) => <StatusTag status={e.status} />, narrow: true },
    { header: 'Result', cell: (e) => <Headline evaluation={e} /> },
    { header: 'Thresholds', cell: (e) => <ChecksTag passed={e.checks_passed} />, narrow: true },
    { header: 'Started', cell: (e) => formatDate(e.created_at), narrow: true },
  ];
}

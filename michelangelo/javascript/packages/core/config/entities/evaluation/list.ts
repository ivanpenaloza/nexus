import { CellType } from '#core/components/cell/constants';
import { MODEL_LABEL, MODEL_TYPE_LABEL } from './constants';

import type { ColumnConfig } from '#core/components/table/types/column-types';
import type { ListViewConfig } from '#core/components/views/types';
import type { EvaluationReportRecord } from './types';

function readLabel(label: string) {
  return (data: unknown) => {
    // cast: accessor receives unknown data; narrowing to expected proto shape for property
    // access; see #1425
    return (data as EvaluationReportRecord)?.metadata?.labels?.[label] ?? null;
  };
}

export const EVALUATION_CELL_CONFIG: ColumnConfig<object>[] = [
  {
    id: 'metadata.name',
    label: 'Evaluation',
    items: [
      {
        id: 'metadata.name',
        url: '/${studio.projectId}/${studio.phase}/evaluations/${data.metadata.name}',
      },
      { id: 'spec.title', type: CellType.DESCRIPTION },
    ],
  },
  { id: 'model', label: 'Model', type: CellType.TEXT, accessor: readLabel(MODEL_LABEL) },
  {
    id: 'modelType',
    label: 'Model type',
    type: CellType.TEXT,
    accessor: readLabel(MODEL_TYPE_LABEL),
  },
  {
    id: 'spec.sourcePipelineRun.name',
    label: 'Source pipeline run',
    type: CellType.LINK,
    url: '/${studio.projectId}/${studio.phase}/runs/${data.spec.sourcePipelineRun.name}',
  },
  { id: 'metadata.creationTimestamp', label: 'Created', type: CellType.DATE },
];

export const EVALUATION_LIST_CONFIG: ListViewConfig<object> = {
  type: 'list',
  tableConfig: {
    columns: EVALUATION_CELL_CONFIG,
    emptyState: {
      title: 'No evaluations yet',
      content:
        "An evaluation is a report of a model's KPIs and charts. It appears here when an evaluation pipeline finishes. Open one to see the report.",
    },
  },
};

import { CellType } from '#core/components/cell/constants';
import { MODEL_LABEL, MODEL_TYPE_LABEL } from './constants';
import { EvaluationReportPage } from './evaluation-report-page';

import type { DetailViewConfig } from '#core/components/views/types';
import type { EvaluationReportRecord } from './types';

function readLabel(label: string) {
  return (data: unknown) => {
    // cast: accessor receives unknown data; narrowing to expected proto shape for property
    // access; see #1425
    return (data as EvaluationReportRecord)?.metadata?.labels?.[label] ?? null;
  };
}

export const EVALUATION_DETAIL_CONFIG: DetailViewConfig = {
  type: 'detail',
  metadata: [
    { id: 'spec.title', label: 'Title', type: CellType.TEXT },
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
      url: '/${studio.projectId}/${studio.phase}/runs/${page.spec.sourcePipelineRun.name}',
    },
    { id: 'metadata.creationTimestamp', label: 'Created', type: CellType.DATE },
  ],
  pages: [
    {
      id: 'report',
      label: 'Report',
      type: 'custom',
      component: EvaluationReportPage,
    },
  ],
};

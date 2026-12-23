import { CellType } from '#core/components/cell/constants';
import { PIPELINE_REVISION_TABLE_CONFIG } from './revision-list';
import { PIPELINE_LAST_UPDATED_CELL, PIPELINE_STATE_CELL, PIPELINE_TYPE_CELL } from './shared';

import type { ColumnConfig } from '#core/components/table/types/column-types';
import type { ListViewConfig } from '#core/components/views/types';

export const PIPELINE_CELL_CONFIG: ColumnConfig<object>[] = [
  {
    id: 'metadata.name',
    label: 'Name',
    url: '/${studio.projectId}/${studio.phase}/pipelines/${data.metadata.name}',
    tooltip: {
      content: 'Click to filter by this pipeline name',
      action: 'filter',
    },
  },
  PIPELINE_LAST_UPDATED_CELL,
  PIPELINE_TYPE_CELL,
  { id: 'spec.owner.name', label: 'Owner', type: CellType.TEXT },
  { id: 'spec.commit.branch', label: 'Branch', type: CellType.TEXT },
  PIPELINE_STATE_CELL,
];

export const PIPELINE_LIST_CONFIG: ListViewConfig<object> = {
  type: 'list',
  tableConfig: {
    columns: PIPELINE_CELL_CONFIG,
    emptyState: {
      title: 'No pipelines yet',
      content:
        'A pipeline is the code that trains or evaluates a model. It is registered from its repository with "ma pipeline apply -f pipeline.yaml". Once registered it appears here with a Run button.',
    },
  },
  variants: [
    { id: 'pipelines', label: 'Pipelines' },
    {
      id: 'revisions',
      label: 'Revisions',
      service: 'revision',
      tableConfig: PIPELINE_REVISION_TABLE_CONFIG,
    },
  ],
};

import { CellType } from '#core/components/cell/constants';
import { interpolate } from '#core/interpolation/interpolate';

import type { ProjectOwnerData } from './types';

const getOwner = (data: unknown) => {
  // cast: accessor/interpolation callbacks receive unknown/any data; narrowing to expected proto shape for property access
  return (data as ProjectOwnerData)?.spec?.owner;
};

export const SHARED_PROJECT_CELL_CONFIG = [
  {
    id: 'metadata.name',
    label: 'Name',
    url: '${row.metadata.name}',
  },
  {
    id: 'metadata.creationTimestamp',
    label: 'Created',
    type: CellType.DATE,
  },
  {
    id: 'spec.owner.owningTeam',
    label: 'Owner',
    description: 'The team that owns the project, or the people who can change it.',
    accessor: (data: unknown) => {
      const owner = getOwner(data);
      if (owner?.team?.displayName) return owner.team.displayName;
      return owner?.owners?.length ? owner.owners.join(', ') : owner?.owningTeam;
    },
    url: interpolate(({ row }) => getOwner(row)?.team?.url),
  },
  {
    id: 'spec.tier',
    label: 'Tier',
    description: "The tier identifies this project's criticality.",
    type: CellType.TAG,
  },
];

/**
 * Projects require an owning team id. No team directory is connected, so new projects
 * carry this placeholder and are attributed to the person who created them.
 */
export const UNASSIGNED_TEAM_ID = '00000000-0000-0000-0000-000000000001';

export const DEFAULT_PROJECT_TIER = 3;

export const PROJECT_TIER_OPTIONS = [
  { id: 1, label: '1: most critical' },
  { id: 2, label: '2' },
  { id: 3, label: '3' },
  { id: 4, label: '4' },
  { id: 5, label: '5: least critical' },
];

/** Namespaces the API refuses to create projects in. */
export const RESERVED_PROJECT_NAMES = ['default', 'ma-system', 'ray-system'];

export const PROJECT_LIST_EMPTY_STATE = {
  title: 'No projects yet',
  content:
    'A project groups the pipelines, models and evaluations of one use case. Choose New project to create the first one.',
};

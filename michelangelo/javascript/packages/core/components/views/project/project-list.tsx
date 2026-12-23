import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button, SIZE } from 'baseui/button';

import { PageHeader } from '#core/components/page-header/page-header';
import { Table } from '#core/components/table/table';
import { useStudioQuery } from '#core/hooks/use-studio-query';
import { PROJECT_LIST_EMPTY_STATE, SHARED_PROJECT_CELL_CONFIG } from './constants';
import { CreateProjectForm } from './create-project-form';

export function ProjectList() {
  const [css, theme] = useStyletron();
  const [isCreating, setIsCreating] = useState(false);

  const { data, isLoading } = useStudioQuery<{
    projectList: {
      items: Array<{
        metadata: {
          name: string;
        };
        spec: {
          description: string;
          owner: {
            owningTeam: string;
            owners?: string[];
          };
          tier: string;
        };
      }>;
    };
  }>({
    queryName: 'ListProject',
    serviceOptions: { namespace: '' },
  });

  return (
    <div className={css({ marginTop: theme.sizing.scale400 })}>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingTop: theme.sizing.scale400,
          paddingBottom: theme.sizing.scale400,
        })}
      >
        <PageHeader label="All Projects" />
        <Button size={SIZE.compact} onClick={() => setIsCreating(true)}>
          New project
        </Button>
      </div>
      <Table
        data={data?.projectList.items ?? []}
        columns={SHARED_PROJECT_CELL_CONFIG}
        loading={isLoading}
        emptyState={PROJECT_LIST_EMPTY_STATE}
      />
      {isCreating && <CreateProjectForm onClose={() => setIsCreating(false)} />}
    </div>
  );
}

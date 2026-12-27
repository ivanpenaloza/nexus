import { useState } from 'react';
import { Button } from 'baseui/button';

import { useComparisonChanges, useComparisons } from '../api/hooks';
import { DataTable } from '../components/data-table';
import { FormDialog } from '../components/form-dialog';
import { formatDate } from '../components/format';
import { Section } from '../components/layout';
import { TextLink } from '../components/text-link';
import { NameDialog } from './name-dialog';

import type { Project, SavedComparison } from '../api/types';
import type { Column } from '../components/data-table';

/** The comparisons that people of the project saved. Nothing is shown until there is one. */
export function SavedComparisons({ project }: { project: Project }) {
  const { data: saved } = useComparisons(project.key);
  const { change, remove } = useComparisonChanges(project.key);
  const [open, setOpen] = useState<{ dialog: 'rename' | 'remove'; what: SavedComparison }>();
  if (!saved?.length) return null;

  const show = (dialog: 'rename' | 'remove', what: SavedComparison) => {
    [change, remove].forEach((m) => m.reset());
    setOpen({ dialog, what });
  };
  const close = () => setOpen(undefined);
  const columns: Column<SavedComparison>[] = [
    {
      header: 'Comparison',
      cell: (c) => <TextLink to={`/p/${project.key}/compare?saved=${c.id}`}>{c.name}</TextLink>,
    },
    {
      header: 'Evaluations',
      align: 'right',
      narrow: true,
      cell: (c) => c.settings.evaluations.length,
    },
    { header: 'Charts', align: 'right', narrow: true, cell: (c) => c.settings.charts.length },
    // Who made each one is not part of what is shared.
    ...(saved.some((c) => c.created_by)
      ? [{ header: 'Saved by', cell: (c: SavedComparison) => c.created_by, narrow: true }]
      : []),
    { header: 'Saved', cell: (c) => formatDate(c.created_at), narrow: true },
    ...(project.role === 'viewer'
      ? []
      : [
          {
            header: 'Change',
            narrow: true,
            cell: (c: SavedComparison) => (
              <>
                <Button
                  kind="tertiary"
                  size="mini"
                  aria-label={`Rename ${c.name}`}
                  onClick={() => show('rename', c)}
                >
                  Rename
                </Button>
                <Button
                  kind="tertiary"
                  size="mini"
                  aria-label={`Remove ${c.name}`}
                  onClick={() => show('remove', c)}
                >
                  Remove
                </Button>
              </>
            ),
          },
        ]),
  ];

  return (
    <div style={{ marginBottom: 32 }}>
      <Section title="Saved comparisons">
        <DataTable
          caption="Saved comparisons"
          columns={columns}
          rows={saved}
          rowKey={(c) => c.id}
        />
      </Section>
      {open?.dialog === 'rename' && (
        <NameDialog
          title="Rename the comparison"
          submitLabel="Rename"
          name={open.what.name}
          isSaving={change.isPending}
          error={change.error}
          onSubmit={(name) => change.mutate({ id: open.what.id, name }, { onSuccess: close })}
          onClose={close}
        />
      )}
      {open?.dialog === 'remove' && (
        <FormDialog
          title={`Remove “${open.what.name}”?`}
          submitLabel="Remove comparison"
          isSaving={remove.isPending}
          error={remove.error}
          onSubmit={() => remove.mutate(open.what.id, { onSuccess: close })}
          onClose={close}
        >
          It goes away for everyone in the project. The evaluations stay.
        </FormDialog>
      )}
    </div>
  );
}

import { useState } from 'react';
import { Button } from 'baseui/button';

import { DataTable } from '../components/data-table';
import { formatDate } from '../components/format';
import { Problem, Section } from '../components/layout';
import { useShares } from './hooks';
import { ShareDialog } from './share-dialog';
import { KIND_WORDS, toShareable, whoCanOpen } from './words';

import type { Share } from '../api/types';

/** Everything that is shared of a project, for its owners to check, change or stop. */
export function SharedFromProject({ project }: { project: string }) {
  const { data, error } = useShares(project, true);
  const [open, setOpen] = useState<Share>();
  return (
    <Section
      title="Shared with other people"
      lead="They see only this, and cannot change it. Sharing does not add them to the project."
    >
      {error ? <Problem error={error} /> : null}
      {data?.shares.length === 0 && 'Nothing. Use Share on a project, model, report or map.'}
      {data && data.shares.length > 0 && (
        <DataTable
          caption="Shared with other people"
          rows={data.shares}
          rowKey={(share) => share.number}
          columns={[
            { header: 'What', cell: (s) => s.name },
            {
              header: 'Kind',
              cell: (s) => KIND_WORDS[s.kind] + (s.about ? `: ${s.about}` : ''),
            },
            {
              header: 'Who can open it',
              cell: (s) => whoCanOpen(s, data.open_links) || 'Nobody yet',
            },
            { header: 'Shared by', cell: (s) => s.created_by, narrow: true },
            { header: 'Since', cell: (s) => formatDate(s.created_at), narrow: true },
            {
              header: 'Change',
              narrow: true,
              cell: (s) => (
                <Button
                  kind="tertiary"
                  size="mini"
                  aria-label={`Change who sees ${s.name}`}
                  onClick={() => setOpen(s)}
                >
                  Change
                </Button>
              ),
            },
          ]}
        />
      )}
      {open && (
        <ShareDialog
          project={project}
          what={toShareable(open)}
          onClose={() => setOpen(undefined)}
        />
      )}
    </Section>
  );
}

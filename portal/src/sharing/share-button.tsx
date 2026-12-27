import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { useShares } from './hooks';
import { Icon } from './icons';
import { ShareDialog } from './share-dialog';
import { isSame, whoCanOpen } from './words';

import type { Project } from '../api/types';
import type { Shareable } from './words';

/** Opens the window to share one thing, and says beside it who can already see it. */
export function ShareButton(props: {
  project: Project | undefined;
  what: Shareable;
  /** Where a page has two of them. */
  label?: string;
}) {
  const [css, theme] = useStyletron();
  const [isOpen, setIsOpen] = useState(false);
  const { project, what } = props;
  const isOwner = project?.role === 'owner';
  const shares = useShares(project?.key ?? '', isOwner);
  if (!project || !isOwner) return null;
  const share = shares.data?.shares.find((one) => isSame(one, what));
  const who = share && whoCanOpen(share, shares.data?.open_links ?? true);

  return (
    <span
      data-no-print
      className={css({ display: 'inline-flex', alignItems: 'center', gap: '10px' })}
    >
      {who && (
        <span
          className={css({
            ...theme.typography.LabelSmall,
            padding: '6px 12px',
            borderRadius: '999px',
            backgroundColor: theme.colors.backgroundTertiary,
            whiteSpace: 'nowrap',
          })}
        >
          {who}
        </span>
      )}
      <Button
        size="compact"
        startEnhancer={<Icon name="share" />}
        onClick={() => setIsOpen(true)}
        aria-haspopup="dialog"
      >
        {props.label ?? 'Share'}
      </Button>
      {isOpen && <ShareDialog project={project.key} what={what} onClose={() => setIsOpen(false)} />}
    </span>
  );
}

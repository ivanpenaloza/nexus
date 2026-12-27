import { useStyletron } from 'baseui';

import { formatDate } from '../components/format';
import { EmptyState, Loaded, PageHeader } from '../components/layout';
import { useReceivedShares } from './hooks';
import { KindPicture } from './kind-picture';
import { KIND_WORDS } from './words';

import type { ReceivedShare } from '../api/types';

/** What other people let this person see. Each one opens by itself, outside the projects. */
export function SharedWithMePage() {
  const [css, theme] = useStyletron();
  const received = useReceivedShares();
  return (
    <>
      <PageHeader
        title="Shared with me"
        lead="Projects, models, reports, comparisons and maps that other people let you see."
      />
      <Loaded query={received}>
        {(all) =>
          all.length ? (
            <ul
              aria-label="Shared with me"
              className={css({
                listStyle: 'none',
                margin: 0,
                padding: '8px',
                border: `1px solid ${theme.colors.borderOpaque}`,
                borderRadius: theme.borders.radius400,
                backgroundColor: theme.colors.backgroundPrimary,
              })}
            >
              {all.map((share) => (
                <li key={share.key}>
                  <Row share={share} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Nothing yet">
              When someone shares a report, a comparison or a map with your email, you find it here.
            </EmptyState>
          )
        }
      </Loaded>
    </>
  );
}

function Row({ share }: { share: ReceivedShare }) {
  const [css, theme] = useStyletron();
  return (
    // Not a link of the router: what is shared opens as a portal of its own.
    <a
      href={`/s/${share.key}`}
      className={css({
        ...theme.typography.ParagraphSmall,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '8px 16px',
        padding: '10px 12px',
        borderRadius: '12px',
        color: theme.colors.contentSecondary,
        textDecoration: 'none',
        ':hover': { backgroundColor: theme.colors.backgroundSecondary },
        ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '-3px' },
      })}
    >
      <span
        className={css({
          flex: 'none',
          display: 'grid',
          placeItems: 'center',
          width: '96px',
          height: '60px',
          borderRadius: '12px',
          backgroundColor: theme.colors.backgroundSecondary,
        })}
      >
        <KindPicture kind={share.kind} />
      </span>
      <span className={css({ flex: '1 1 240px', minWidth: 0, overflowWrap: 'anywhere' })}>
        <span
          className={css({
            ...theme.typography.LabelMedium,
            display: 'block',
            color: theme.colors.contentPrimary,
          })}
        >
          {share.name}
        </span>
        {KIND_WORDS[share.kind]}
        {share.about && `: ${share.about}`}. Shared by {share.shared_by}
      </span>
      {share.is_new && (
        <span
          className={css({
            ...theme.typography.LabelSmall,
            padding: '3px 12px',
            borderRadius: '999px',
            color: theme.colors.buttonPrimaryText,
            backgroundColor: theme.colors.buttonPrimaryFill,
          })}
        >
          New
        </span>
      )}
      <span>{formatDate(share.shared_at)}</span>
    </a>
  );
}

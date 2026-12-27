import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { NexusSymbol } from '../components/nexus-symbol';
import { BarBadge, Frame, NAME_STYLE } from '../shell/frame';
import { NEXUS_PALETTE } from '../theme/nexus-theme';

import type { ReactNode } from 'react';
import type { OpenShare } from './open-share';

/** The frame around what was shared. `me` is the email of the visitor, if they logged in. */
export function SharedShell(props: {
  share: OpenShare | undefined;
  me: string | undefined;
  children: ReactNode;
}) {
  const [css, theme] = useStyletron();
  const { share, me } = props;
  const name = css({ ...theme.typography.HeadingXSmall, ...NAME_STYLE, gap: '8px' });
  const quiet = css({ ...theme.typography.LabelMedium, color: NEXUS_PALETTE.teal100 });
  const logo = (
    <>
      <NexusSymbol size={32} />
      Nexus
    </>
  );
  const bar = (
    <>
      {share ? (
        <Link to={share.home} className={name}>
          {logo}
        </Link>
      ) : (
        // The bar of a share that did not open leads to Nexus itself.
        <a href="/" className={name}>
          {logo}
        </a>
      )}
      {share && (
        <span
          className={`${quiet} ${css({
            marginLeft: theme.sizing.scale800,
            '@media (max-width: 760px)': { order: 3, flexBasis: '100%', margin: '4px 0 10px' },
          })}`}
        >
          Shared by {share.shared_by}
        </span>
      )}
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '8px 16px',
          marginLeft: 'auto',
        })}
      >
        {share && <BarBadge>View only</BarBadge>}
        {me && <span className={quiet}>{me}</span>}
        {me && (
          <a
            href="/shared"
            className={`${quiet} ${css({
              color: NEXUS_PALETTE.white,
              textUnderlineOffset: '3px',
              ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal200}` },
            })}`}
          >
            Shared with me
          </a>
        )}
      </div>
    </>
  );
  return <Frame bar={bar}>{props.children}</Frame>;
}

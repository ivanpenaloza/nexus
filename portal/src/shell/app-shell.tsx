import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Link } from 'react-router-dom';

import { useApi } from '../api/api-context';
import { NexusSymbol } from '../components/nexus-symbol';
import { BANAMEX_FONT_FAMILY, BANAMEX_PALETTE } from '../theme/banamex-theme';

import type { ReactNode } from 'react';

/** The frame around every page: the Nexus bar on top, the page below. */
export function AppShell(props: { onSignOut: () => void; children: ReactNode }) {
  const [css, theme] = useStyletron();
  const { user } = useApi();
  return (
    <div
      className={css({
        minHeight: '100vh',
        backgroundColor: '#F6FAFB',
        fontFamily: BANAMEX_FONT_FAMILY,
        color: theme.colors.contentPrimary,
      })}
    >
      <header
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: '64px',
          padding: `0 ${theme.sizing.scale800}`,
          backgroundColor: BANAMEX_PALETTE.teal800,
        })}
      >
        <Link
          to="/"
          className={css({
            ...theme.typography.HeadingXSmall,
            display: 'flex',
            alignItems: 'center',
            gap: theme.sizing.scale300,
            color: BANAMEX_PALETTE.white,
            textDecoration: 'none',
            letterSpacing: '0.02em',
          })}
        >
          <NexusSymbol size={32} />
          Nexus
        </Link>
        <div className={css({ display: 'flex', alignItems: 'center', gap: theme.sizing.scale500 })}>
          <span
            className={css({ ...theme.typography.LabelMedium, color: BANAMEX_PALETTE.teal100 })}
          >
            {user}
          </span>
          <Button
            kind="secondary"
            size="compact"
            onClick={props.onSignOut}
            overrides={{
              BaseButton: {
                style: {
                  backgroundColor: 'transparent',
                  color: BANAMEX_PALETTE.white,
                  boxShadow: `inset 0 0 0 1px ${BANAMEX_PALETTE.teal200}`,
                  ':hover': { backgroundColor: BANAMEX_PALETTE.teal700 },
                },
              },
            }}
          >
            Log out
          </Button>
        </div>
      </header>
      <main
        className={css({
          maxWidth: '1200px',
          margin: '0 auto',
          padding: `${theme.sizing.scale800} ${theme.sizing.scale800} ${theme.sizing.scale1600}`,
        })}
      >
        {props.children}
      </main>
    </div>
  );
}

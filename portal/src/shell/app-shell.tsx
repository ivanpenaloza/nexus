import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Link } from 'react-router-dom';

import { useApi } from '../api/api-context';
import { useEnvironment } from '../api/hooks';
import { NexusSymbol } from '../components/nexus-symbol';
import { NEXUS_FONT_FAMILY, NEXUS_PALETTE } from '../theme/nexus-theme';

import type { ReactNode } from 'react';

const ENVIRONMENT_LABELS = { local: 'Local', dev: 'Dev', production: undefined };

/** The frame around every page: the Nexus bar on top, the page below. */
export function AppShell(props: { onSignOut: () => void; children: ReactNode }) {
  const [css, theme] = useStyletron();
  const { user } = useApi();
  const environment = useEnvironment();
  const badge = environment && ENVIRONMENT_LABELS[environment];
  return (
    <div
      className={css({
        minHeight: '100vh',
        backgroundColor: '#F6FAFB',
        fontFamily: NEXUS_FONT_FAMILY,
        color: theme.colors.contentPrimary,
      })}
    >
      <a
        href="#content"
        className={css({
          position: 'absolute',
          left: theme.sizing.scale800,
          top: '-100px',
          zIndex: 1,
          padding: `${theme.sizing.scale300} ${theme.sizing.scale600}`,
          borderRadius: theme.borders.radius300,
          backgroundColor: NEXUS_PALETTE.white,
          color: NEXUS_PALETTE.teal800,
          ':focus': { top: theme.sizing.scale300 },
        })}
      >
        Skip to content
      </a>
      <header
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: '64px',
          padding: `0 ${theme.sizing.scale800}`,
          backgroundColor: NEXUS_PALETTE.teal800,
        })}
      >
        <Link
          to="/"
          className={css({
            ...theme.typography.HeadingXSmall,
            display: 'flex',
            alignItems: 'center',
            gap: theme.sizing.scale300,
            color: NEXUS_PALETTE.white,
            textDecoration: 'none',
            letterSpacing: '0.02em',
          })}
        >
          <NexusSymbol size={32} />
          Nexus
        </Link>
        <div className={css({ display: 'flex', alignItems: 'center', gap: theme.sizing.scale500 })}>
          {badge && (
            <span
              className={css({
                ...theme.typography.LabelSmall,
                padding: `${theme.sizing.scale100} ${theme.sizing.scale500}`,
                borderRadius: '999px',
                backgroundColor: NEXUS_PALETTE.teal700,
                color: NEXUS_PALETTE.white,
              })}
            >
              {badge}
            </span>
          )}
          <span className={css({ ...theme.typography.LabelMedium, color: NEXUS_PALETTE.teal100 })}>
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
                  color: NEXUS_PALETTE.white,
                  boxShadow: `inset 0 0 0 1px ${NEXUS_PALETTE.teal200}`,
                  ':hover': { backgroundColor: NEXUS_PALETTE.teal700 },
                },
              },
            }}
          >
            Log out
          </Button>
        </div>
      </header>
      <main
        id="content"
        tabIndex={-1}
        className={css({
          maxWidth: '1360px',
          outline: 'none',
          margin: '0 auto',
          padding: `${theme.sizing.scale800} ${theme.sizing.scale800} ${theme.sizing.scale1600}`,
        })}
      >
        {props.children}
      </main>
    </div>
  );
}

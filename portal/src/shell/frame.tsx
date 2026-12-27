import { useStyletron } from 'baseui';

import { NEXUS_FONT_FAMILY, NEXUS_PALETTE } from '../theme/nexus-theme';

import type { ReactNode } from 'react';

/** The name beside the symbol, on the left of the bar. */
export const NAME_STYLE = {
  display: 'flex',
  alignItems: 'center',
  color: NEXUS_PALETTE.white,
  textDecoration: 'none',
  letterSpacing: '0.02em',
} as const;

/** A dark bar on top, the page below, and whatever floats over both. */
export function Frame(props: { bar: ReactNode; children: ReactNode; over?: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <div
      data-shell
      className={css({
        minHeight: '100vh',
        backgroundColor: '#F6FAFB',
        fontFamily: NEXUS_FONT_FAMILY,
        color: theme.colors.contentPrimary,
      })}
    >
      <a
        data-no-print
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
        data-no-print
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          minHeight: '64px',
          padding: `0 ${theme.sizing.scale800}`,
          backgroundColor: NEXUS_PALETTE.teal800,
          '@media (max-width: 760px)': { paddingTop: '10px' },
        })}
      >
        {props.bar}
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
      {props.over}
    </div>
  );
}

/** A few words in a rounded shape on the bar. */
export function BarBadge({ children }: { children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <span
      className={css({
        ...theme.typography.LabelSmall,
        padding: `${theme.sizing.scale100} ${theme.sizing.scale500}`,
        borderRadius: '999px',
        backgroundColor: NEXUS_PALETTE.teal700,
        color: NEXUS_PALETTE.white,
        whiteSpace: 'nowrap',
      })}
    >
      {children}
    </span>
  );
}

import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Link, useLocation } from 'react-router-dom';

import { useApi } from '../api/api-context';
import { useEnvironment } from '../api/hooks';
import { Assistant } from '../assistant/assistant';
import { NexusSymbol } from '../components/nexus-symbol';
import { useReceivedShares } from '../sharing/hooks';
import { NEXUS_PALETTE } from '../theme/nexus-theme';
import { BarBadge, Frame, NAME_STYLE } from './frame';

import type { ReactNode } from 'react';

const ENVIRONMENT_LABELS = { local: 'Local', dev: 'Dev', production: undefined };

const SHARED = '/shared';

/** Pages of a pipeline are inside its project, but people reach them from Pipelines. */
const PLACES = [
  {
    label: 'Projects',
    to: '/',
    isHere: (at: string) =>
      !/^\/(pipelines|schedules|engine|shared)|^\/p\/[^/]+\/pipelines/.test(at),
  },
  {
    label: 'Pipelines',
    to: '/pipelines',
    isHere: (at: string) => /^\/pipelines|^\/p\/[^/]+\/pipelines/.test(at),
  },
  { label: 'Schedules', to: '/schedules', isHere: (at: string) => at.startsWith('/schedules') },
  { label: 'Engine', to: '/engine', isHere: (at: string) => at.startsWith('/engine') },
  { label: 'Shared with me', to: SHARED, isHere: (at: string) => at.startsWith(SHARED) },
];

function Places() {
  const [css, theme] = useStyletron();
  const { pathname } = useLocation();
  const unseen = useReceivedShares().data?.filter((share) => share.is_new).length;
  return (
    <nav
      aria-label="Nexus"
      className={css({
        display: 'flex',
        gap: '4px',
        marginLeft: theme.sizing.scale800,
        marginRight: 'auto',
        // On a phone it gets a line of its own, under the name.
        '@media (max-width: 760px)': {
          order: 3,
          flexBasis: '100%',
          margin: '4px -12px 8px',
          overflowX: 'auto',
        },
      })}
    >
      {PLACES.map(({ label, to, isHere }) => {
        const isOn = isHere(pathname);
        return (
          <Link
            key={to}
            to={to}
            aria-current={isOn ? 'page' : undefined}
            className={css({
              ...theme.typography.LabelMedium,
              padding: '10px 14px',
              '@media (max-width: 420px)': { paddingLeft: '10px', paddingRight: '10px' },
              borderRadius: '999px',
              color: isOn ? NEXUS_PALETTE.white : NEXUS_PALETTE.teal100,
              backgroundColor: isOn ? NEXUS_PALETTE.teal700 : 'transparent',
              textDecoration: 'none',
              whiteSpace: 'nowrap',
              ':hover': { backgroundColor: NEXUS_PALETTE.teal700 },
              ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal200}` },
            })}
          >
            {label}
            {to === SHARED && unseen ? (
              <span
                aria-label={`${unseen} new`}
                className={css({
                  ...theme.typography.LabelSmall,
                  marginLeft: '8px',
                  padding: '1px 8px',
                  borderRadius: '999px',
                  backgroundColor: NEXUS_PALETTE.white,
                  color: NEXUS_PALETTE.teal800,
                })}
              >
                {unseen}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** The frame around every page: the Nexus bar on top, the page below. */
export function AppShell(props: { onSignOut: () => void; children: ReactNode }) {
  const [css, theme] = useStyletron();
  const { email } = useApi();
  const environment = useEnvironment();
  const badge = environment && ENVIRONMENT_LABELS[environment];
  const bar = (
    <>
      <Link
        to="/"
        className={css({
          ...theme.typography.HeadingXSmall,
          ...NAME_STYLE,
          gap: theme.sizing.scale300,
        })}
      >
        <NexusSymbol size={32} />
        Nexus
      </Link>
      <Places />
      <div className={css({ display: 'flex', alignItems: 'center', gap: theme.sizing.scale500 })}>
        {badge && <BarBadge>{badge}</BarBadge>}
        <span className={css({ ...theme.typography.LabelMedium, color: NEXUS_PALETTE.teal100 })}>
          {email}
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
    </>
  );
  return (
    <Frame bar={bar} over={<Assistant />}>
      {props.children}
    </Frame>
  );
}

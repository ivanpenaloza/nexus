import { Fragment } from 'react';
import { useStyletron } from 'baseui';
import { StatefulPopover } from 'baseui/popover';
import { Link } from 'react-router-dom';

import { useModels } from '../api/hooks';
import { NEXUS_PALETTE } from '../theme/nexus-theme';
import { flowPath, modelPath, productionPath, systemPath } from './paths';

import type { Model } from '../api/types';

/** Where a screen is in the process: the whole system, then its four parts. */
export type Step = 'system' | 'data' | 'features' | 'training' | 'production';

/** Data and features are two parts of the process and one screen. */
const sameScreen = (step: Step, here: Step | undefined) =>
  step === here ||
  (step === 'data' && here === 'features') ||
  (step === 'features' && here === 'data');

const LINE = '#E3ECEE';
const FOCUS = { outline: `3px solid ${NEXUS_PALETTE.teal500}`, outlineOffset: '2px' };

/** The way from one part of the process to another, on top of every screen of it. */
export function ProcessSteps(props: { project: string; model?: string; here?: Step }) {
  const [css] = useStyletron();
  const { project, model, here } = props;
  const models = useModels(project).data;
  const ofModel = [
    { id: 'training', label: '3. Training', path: modelPath },
    { id: 'production', label: '4. Production', path: productionPath },
  ] as const;
  return (
    <nav
      data-no-print
      aria-label="The process"
      className={css({
        position: 'relative',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '4px 6px',
        minHeight: '52px',
        margin: '-24px 0 20px',
        backgroundColor: NEXUS_PALETTE.white,
        // From one side of the window to the other, without making the page wider.
        boxShadow: `0 0 0 100vmax ${NEXUS_PALETTE.white}`,
        clipPath: 'inset(0 -100vmax)',
        // On a phone it is one line that moves under the finger.
        '@media (max-width: 760px)': { flexWrap: 'nowrap', overflowX: 'auto' },
        '::after': {
          content: '""',
          position: 'absolute',
          right: 0,
          bottom: 0,
          left: 0,
          height: '1px',
          backgroundColor: LINE,
          boxShadow: `0 0 0 100vmax ${LINE}`,
          clipPath: 'inset(0 -100vmax)',
        },
      })}
    >
      <Place to={systemPath(project)} isHere={here === 'system'}>
        The whole system
      </Place>
      <span
        aria-hidden
        className={css({
          width: '1px',
          height: '24px',
          margin: '0 8px',
          backgroundColor: '#BCD3DA',
        })}
      />
      <Place to={flowPath(project)} isHere={sameScreen('data', here)}>
        1. Data
      </Place>
      <Arrow />
      <Place to={flowPath(project)} isHere={sameScreen('features', here)}>
        2. Features
      </Place>
      {ofModel.map(({ id, label, path }) => {
        const only = model ?? (models?.length === 1 ? models[0].key : undefined);
        const isHere = here === id;
        return (
          <Fragment key={id}>
            <Arrow />
            {only !== undefined || !models?.length ? (
              <Place
                to={only === undefined ? `/p/${project}` : path(project, only)}
                isHere={isHere}
              >
                {label}
              </Place>
            ) : (
              <Choose label={label} models={models} to={(key) => path(project, key)} />
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}

const PILL = {
  display: 'inline-flex',
  flexShrink: 0,
  alignItems: 'center',
  gap: '6px',
  boxSizing: 'border-box',
  minHeight: '44px',
  padding: '0 14px',
  border: 0,
  borderRadius: '999px',
  backgroundColor: 'transparent',
  color: NEXUS_PALETTE.teal800,
  fontFamily: 'inherit',
  fontSize: '15px',
  fontWeight: 500,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  ':hover': { backgroundColor: NEXUS_PALETTE.teal50 },
  ':focus-visible': FOCUS,
} as const;

function Place(props: { to: string; isHere: boolean; children: string }) {
  const [css] = useStyletron();
  const on = { backgroundColor: NEXUS_PALETTE.teal100, fontWeight: 700 };
  return (
    <Link
      to={props.to}
      aria-current={props.isHere ? 'page' : undefined}
      className={css({ ...PILL, ...(props.isHere ? on : {}) })}
    >
      {props.children}
    </Link>
  );
}

/** With several models, the person says which one. */
function Choose(props: { label: string; models: Model[]; to: (model: string) => string }) {
  const [css] = useStyletron();
  return (
    <StatefulPopover
      placement="bottomLeft"
      focusLock
      autoFocus
      content={({ close }) => (
        <div
          role="group"
          aria-label={`${props.label}: choose a model`}
          className={css({ display: 'flex', flexDirection: 'column', padding: '8px' })}
        >
          {props.models.map(({ key, name }) => (
            <Link key={key} to={props.to(key)} onClick={close} className={css(PILL)}>
              {name}
            </Link>
          ))}
        </div>
      )}
    >
      <button type="button" className={css(PILL)}>
        {props.label}
        <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden>
          <path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="2.5" />
        </svg>
      </button>
    </StatefulPopover>
  );
}

function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden style={{ flexShrink: 0 }}>
      <path
        d="M5 12h13M13 6l6 6-6 6"
        fill="none"
        stroke="#6B8C97"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

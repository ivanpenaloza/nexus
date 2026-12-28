import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { Icon } from '../trainings/icons';

import type { ReactNode } from 'react';

/** A white card of the panel. */
export function PanelCard(props: { title?: string; children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <section
      aria-label={props.title}
      className={css({
        padding: '16px 18px',
        borderRadius: '20px',
        border: `1px solid ${NEXUS_PALETTE.teal100}`,
        backgroundColor: NEXUS_PALETTE.white,
      })}
    >
      {props.title && (
        <h2
          className={css({ ...theme.typography.LabelLarge, fontWeight: 700, margin: '0 0 10px' })}
        >
          {props.title}
        </h2>
      )}
      {props.children}
    </section>
  );
}

type StepState = 'waiting' | 'running' | 'done' | 'failed';

const WORDS = { waiting: 'waiting', running: 'now', done: 'done', failed: 'failed' };
const INKS = { waiting: '#56707A', running: '#003746', done: '#0A6B3D', failed: '#8A0031' };

/** Things that happen one after another, and how far they are. */
export function StepList(props: {
  steps: { name: string; state: StepState; why?: string | null }[];
}) {
  const [css] = useStyletron();
  return (
    <ul className={css({ display: 'grid', gap: '10px', margin: 0, padding: 0, listStyle: 'none' })}>
      {props.steps.map(({ name, state, why }) => (
        <li key={name} style={{ color: INKS[state] }}>
          <span className={css({ display: 'flex', alignItems: 'center', gap: '10px' })}>
            <span
              role="img"
              aria-label={WORDS[state]}
              className={css({ width: '18px', display: 'grid', placeItems: 'center' })}
            >
              {state === 'done' && <Icon name="check" />}
              {state === 'failed' && <Icon name="close" />}
              {(state === 'waiting' || state === 'running') && (
                <span
                  className={css({
                    width: state === 'running' ? '12px' : '8px',
                    height: state === 'running' ? '12px' : '8px',
                    borderRadius: '50%',
                    backgroundColor: state === 'running' ? NEXUS_PALETTE.teal500 : '#BCD3DA',
                  })}
                />
              )}
            </span>
            {name}
          </span>
          {why && (
            <span
              className={css({ display: 'block', paddingLeft: '28px', overflowWrap: 'anywhere' })}
            >
              {why}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** One number with its name, and a few words under it. */
export function Tile(props: { name: string; value: string; about?: string; isWrong?: boolean }) {
  const [css, theme] = useStyletron();
  return (
    <div
      className={css({
        display: 'grid',
        gap: '2px',
        padding: '12px 14px',
        borderRadius: '16px',
        border: `1px solid ${props.isWrong ? '#A3003A' : NEXUS_PALETTE.teal100}`,
        backgroundColor: NEXUS_PALETTE.white,
      })}
    >
      <span className={css({ ...theme.typography.ParagraphSmall, color: '#56707A' })}>
        {props.name}
      </span>
      <strong className={css({ ...theme.typography.HeadingXSmall })}>{props.value}</strong>
      {props.about && (
        <span
          className={css({
            ...theme.typography.ParagraphXSmall,
            color: props.isWrong ? '#8A0031' : '#56707A',
          })}
        >
          {props.about}
        </span>
      )}
    </div>
  );
}

export function Tiles({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
      {children}
    </div>
  );
}

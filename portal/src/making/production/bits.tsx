import { useId } from 'react';
import { useStyletron } from 'baseui';

import { Panel } from '../../components/layout';
import { INK, LINE, MONO } from '../../pipelines/parts';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';

import type { ReactNode } from 'react';

/** The line of a limit, in the charts and beside their names. */
export const LIMIT_COLOR = '#A3003A';

/** One white card of the screen, with its name. */
export function Box(props: { title: ReactNode; children: ReactNode }) {
  const [css] = useStyletron();
  const id = useId();
  return (
    <section aria-labelledby={id} className={css({ minWidth: 0 })}>
      <Panel>
        <h2
          id={id}
          className={css({
            margin: '0 0 14px',
            fontSize: '16px',
            lineHeight: '22px',
            fontWeight: 700,
            color: NEXUS_PALETTE.teal800,
          })}
        >
          {props.title}
        </h2>
        <div className={css({ display: 'grid', gap: '14px', gridTemplateColumns: '100%' })}>
          {props.children}
        </div>
      </Panel>
    </section>
  );
}

/** Quiet words under something. */
export function Note({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <p className={css({ margin: 0, fontSize: '14px', lineHeight: '20px', color: INK.soft })}>
      {children}
    </p>
  );
}

/** Buttons beside each other, in as many lines as they need. */
export function Row({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px' }}>
      {children}
    </div>
  );
}

/** Text that a computer sends or answers. */
export function Said({ label, children }: { label: string; children: string }) {
  const [css] = useStyletron();
  return (
    <pre
      role="group"
      aria-label={label}
      className={css({
        margin: 0,
        padding: '12px 16px',
        borderRadius: '10px',
        border: `1px solid ${LINE}`,
        backgroundColor: '#F3F8F9',
        overflowX: 'auto',
        fontFamily: MONO,
        fontSize: '13px',
        lineHeight: '22px',
      })}
    >
      {children}
    </pre>
  );
}

/** A question inside a card, answered there. */
export function Asking({ label, children }: { label: string; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      role="group"
      aria-label={label}
      className={css({
        display: 'grid',
        gap: '12px',
        padding: '14px 16px',
        borderRadius: '12px',
        backgroundColor: '#FFF0D6',
        color: '#6B4700',
        fontSize: '15px',
        lineHeight: '22px',
      })}
    >
      {children}
    </div>
  );
}

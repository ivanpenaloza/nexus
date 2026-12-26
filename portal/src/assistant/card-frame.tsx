import { useStyletron } from 'baseui';

import type { ReactNode } from 'react';

/** The box around what the assistant shows. */
export function Frame({ title, children }: { title: string; children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <section
      aria-label={title}
      className={css({
        display: 'grid',
        gap: '12px',
        padding: '16px',
        border: '1px solid #C4D9DF',
        borderRadius: '14px',
        backgroundColor: theme.colors.backgroundPrimary,
        fontSize: '15px',
        lineHeight: 1.4,
      })}
    >
      <div className={css({ fontWeight: 600, overflowWrap: 'anywhere' })}>{title}</div>
      {children}
    </section>
  );
}

export function Quiet({ children }: { children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <div className={css({ fontSize: '14px', color: theme.colors.contentSecondary })}>
      {children}
    </div>
  );
}

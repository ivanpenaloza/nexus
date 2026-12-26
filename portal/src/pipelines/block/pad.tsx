import { useStyletron } from 'baseui';

import { NARROW } from '../control/ui';
import { INK } from '../parts';

import type { ReactNode } from 'react';

/** The space inside a tab, with a sentence above when it helps. */
export function Pad({ note, children }: { note?: string; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
        boxSizing: 'border-box',
        minHeight: '300px',
        padding: '18px 24px 22px',
        fontSize: '14px',
        lineHeight: '20px',
        [NARROW]: { padding: '16px' },
      })}
    >
      {note && (
        <p className={css({ margin: 0, fontSize: '15px', lineHeight: '22px', color: INK.soft })}>
          {note}
        </p>
      )}
      {children}
    </div>
  );
}

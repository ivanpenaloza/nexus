import { useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';

import type { ReactNode } from 'react';

/** Below this width the parts of the editor go one under another, and the page scrolls. */
export const STACKED = '@media (max-width: 1100px)';

/** Everything under the bar of Nexus, from side to side: the other pages have margins. */
export function FullPage({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(64);
  useEffect(() => {
    // The bar can take two lines when the window is not wide.
    const bar = box.current?.closest('main')?.previousElementSibling;
    if (!(bar instanceof HTMLElement) || typeof ResizeObserver === 'undefined') return;
    const look = new ResizeObserver(() => setTop(bar.offsetHeight || 64));
    look.observe(bar);
    return () => look.disconnect();
  }, []);
  return (
    <div
      ref={box}
      style={{ top }}
      className={css({
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'auto',
        isolation: 'isolate',
        backgroundColor: '#F6FAFB',
        [STACKED]: { position: 'static', margin: '-24px -24px -64px', overflow: 'visible' },
      })}
    >
      {children}
    </div>
  );
}

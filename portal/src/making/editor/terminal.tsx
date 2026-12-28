import { useLayoutEffect, useRef } from 'react';
import { useStyletron } from 'baseui';

import { MONO } from '../../pipelines/parts';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';

/** What the code wrote while it was training. It follows the end until the person scrolls up. */
export function Terminal({ lines, empty }: { lines: string[]; empty: string }) {
  const [css, theme] = useStyletron();
  const box = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(true);
  useLayoutEffect(() => {
    if (box.current && isAtEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines.length]);
  return (
    <section
      aria-label="Terminal"
      className={css({
        display: 'flex',
        flexDirection: 'column',
        flex: '0 0 210px',
        minHeight: 0,
        padding: '10px 16px',
        borderTop: `1px solid ${NEXUS_PALETTE.teal100}`,
        backgroundColor: '#F3F9FA',
      })}
    >
      <strong className={css({ ...theme.typography.LabelSmall, fontWeight: 700 })}>Terminal</strong>
      <div
        ref={box}
        role="log"
        aria-label="What the training says"
        tabIndex={0}
        onScroll={({ currentTarget: at }) => {
          isAtEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < 24;
        }}
        className={css({
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          fontFamily: MONO,
          fontSize: '13px',
          lineHeight: '19px',
          whiteSpace: 'pre',
        })}
      >
        {lines.length ? (
          lines.map((line, i) => <div key={i}>{line || ' '}</div>)
        ) : (
          <span className={css({ color: '#56707A' })}>{empty}</span>
        )}
      </div>
    </section>
  );
}

import { useLayoutEffect, useRef } from 'react';
import { useStyletron } from 'baseui';

import { MONO } from '../../pipelines/parts';

/** What the code wrote while it was training. It follows the end until the person scrolls up. */
export function Terminal({ lines, empty }: { lines: string[]; empty: string }) {
  const [css] = useStyletron();
  const box = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(true);
  useLayoutEffect(() => {
    if (box.current && isAtEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines.length]);
  return (
    <div
      ref={box}
      role="log"
      aria-label="What the training says"
      tabIndex={0}
      onScroll={({ currentTarget: at }) => {
        isAtEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < 24;
      }}
      className={css({
        maxHeight: '300px',
        overflow: 'auto',
        fontFamily: MONO,
        fontSize: '13px',
        lineHeight: '19px',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
      })}
    >
      {lines.length ? (
        lines.map((line, i) => <div key={i}>{line || ' '}</div>)
      ) : (
        <span className={css({ color: '#56707A' })}>{empty}</span>
      )}
    </div>
  );
}

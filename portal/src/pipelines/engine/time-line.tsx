import { useStyletron } from 'baseui';

import { INK } from '../parts';
import { clockWithSeconds } from '../time';
import { CHART, NARROW, ROW, WIDE } from './styles';
import { position, ticksOf } from './timeline';

import type { Span } from './timeline';

/** Where the drawing has no room for every time. */
const TIGHT = '@media (max-width: 1199px)';

/** The present, across each row. */
export function NowLine({ now, span }: { now: number; span: Span }) {
  const [css] = useStyletron();
  return (
    <span
      aria-hidden
      className={css({
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: `${position(now, span)}%`,
        zIndex: 2,
        width: '2px',
        marginLeft: '-1px',
        backgroundColor: INK.strong,
        pointerEvents: 'none',
      })}
    />
  );
}

/** The times over the drawing. A time too close to the present gives way to it. */
export function TimeAxis(props: { now: number; span: Span; nowWord: string }) {
  const [css] = useStyletron();
  const { now, span } = props;
  const at = position(now, span);
  return (
    <div className={css({ ...ROW, fontSize: '13px', lineHeight: '18px', color: INK.soft })}>
      <span className={css({ [NARROW]: { display: 'none' } })} />
      <div className={css({ ...CHART, height: '32px', fontVariantNumeric: 'tabular-nums' })}>
        {ticksOf(span).map((tick, i) => {
          const x = position(tick.at, span);
          if (Math.abs(x - at) < 11 || x > 97) return null;
          return (
            <span
              key={tick.at}
              className={css({
                position: 'absolute',
                top: '7px',
                left: `${x}%`,
                transform: x < 4 ? 'translateX(6px)' : 'translateX(-50%)',
                [TIGHT]: { display: i % 2 || Math.abs(x - at) < 16 ? 'none' : 'inline' },
              })}
            >
              {tick.label}
            </span>
          );
        })}
        <span
          className={css({
            position: 'absolute',
            top: '6px',
            left: `${at}%`,
            zIndex: 3,
            transform: at > 90 ? 'translateX(-90%)' : 'translateX(-50%)',
            padding: '1px 9px',
            borderRadius: '999px',
            backgroundColor: INK.strong,
            color: '#FFFFFF',
            fontWeight: 700,
            whiteSpace: 'nowrap',
          })}
        >
          Now
          <span className={css({ [TIGHT]: { display: 'none' } })}> {clockWithSeconds(now)}</span>
        </span>
      </div>
      <span
        className={css({
          padding: '7px 16px',
          fontWeight: 600,
          [WIDE]: { display: 'block' },
          [NARROW]: { display: 'none' },
        })}
      >
        {props.nowWord}
      </span>
    </div>
  );
}

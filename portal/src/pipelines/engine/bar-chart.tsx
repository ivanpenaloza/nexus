import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { INK, LINE } from '../parts';
import { barWords, colorOf } from './bar-words';
import { CHART, EXPECTED, UNKNOWN } from './styles';
import { NowLine } from './time-line';
import { position } from './timeline';

import type { PlacedBar, Span } from './timeline';
import type { ReactNode } from 'react';

type Props = {
  bars: PlacedBar[];
  span: Span;
  now: number;
  /** The last news; before `now` when Airflow is not answering. */
  seen: number;
  total: number;
  laneHeight: number;
  /** The bar that was pressed. */
  pressed: string | undefined;
  onPress: (id: string) => void;
  onPoint: (id: string | undefined) => void;
};

/** The places over time. Each bar is as tall as the memory it holds. */
export function BarChart(props: Props) {
  const [css] = useStyletron();
  const { bars, span, now, seen, total, laneHeight } = props;
  const shown = bars.filter((bar) => bar.to >= span.from);
  return (
    <div
      role="group"
      aria-label="Blocks over time"
      className={css({
        ...CHART,
        minHeight: `${total * laneHeight}px`,
        backgroundColor: '#FBFDFD',
      })}
    >
      {Array.from({ length: total - 1 }, (_, i) => (
        <span
          key={i}
          className={css({
            position: 'absolute',
            left: 0,
            right: 0,
            top: `${(i + 1) * laneHeight}px`,
            height: '1px',
            backgroundColor: LINE,
          })}
        />
      ))}
      {shown.map((bar) => (
        <OneBar key={bar.id} bar={bar} {...props} room={roomAfter(bar, shown, span)} />
      ))}
      {shown
        .filter((bar) => bar.state === 'running')
        .map((bar) => {
          // What comes after the last news: expected, or not known.
          const end = seen < now ? now : bar.expected;
          const from = Math.max(bar.from, seen);
          if (!end || end <= from) return null;
          return (
            <span
              key={bar.id}
              aria-hidden
              className={css({
                ...placeOf(bar, props),
                left: `${position(from, span)}%`,
                width: `${Math.min(100, position(end, span)) - position(from, span)}%`,
                border: `1px solid ${seen < now ? '#A9BEC5' : '#8DB4DB'}`,
                borderLeftWidth: 0,
                borderRadius: '0 6px 6px 0',
                background: seen < now ? UNKNOWN : EXPECTED,
              })}
            />
          );
        })}
      <NowLine now={now} span={span} />
    </div>
  );
}

const placeOf = (bar: PlacedBar, { laneHeight, total }: Pick<Props, 'laneHeight' | 'total'>) =>
  ({
    position: 'absolute',
    boxSizing: 'border-box',
    top: `${(total - bar.lane - bar.places) * laneHeight + 3}px`,
    height: `${bar.places * laneHeight - 6}px`,
  }) as const;

/** The free width to the right of a bar, in percent, where the name of a run can stand. */
function roomAfter(bar: PlacedBar, bars: PlacedBar[], span: Span): number {
  const end = Math.max(bar.to, bar.expected ?? 0);
  const next = Math.min(
    span.to,
    ...bars.filter((other) => other !== bar && other.to > bar.to).map((other) => other.from)
  );
  return Math.max(0, position(next, span) - position(end, span));
}

function OneBar({ bar, room, ...props }: Props & { bar: PlacedBar; room: number }) {
  const [css] = useStyletron();
  const { span, laneHeight, total } = props;
  const left = Math.max(0, position(bar.from, span));
  const right = position(bar.to, span);
  const isPressed = props.pressed === bar.id;
  const name = bar.name ?? 'Another project';
  const isShort = right - left < 8;
  return (
    <>
      <button
        type="button"
        aria-pressed={isPressed}
        aria-label={barWords(bar)}
        onClick={() => props.onPress(bar.id)}
        onMouseEnter={() => props.onPoint(bar.id)}
        onMouseLeave={() => props.onPoint(undefined)}
        onFocus={() => props.onPoint(bar.id)}
        onBlur={() => props.onPoint(undefined)}
        className={css({
          ...placeOf(bar, props),
          left: `${left}%`,
          width: `max(5px, calc(${right - left}% - 1px))`,
          padding: '6px 4px 6px 8px',
          border: 0,
          borderRadius: '6px',
          backgroundColor: colorOf(bar.state),
          color: '#FFFFFF',
          fontFamily: 'inherit',
          fontWeight: 600,
          textAlign: 'left',
          cursor: 'pointer',
          boxShadow: isPressed ? `0 0 0 1px #FFFFFF, 0 0 0 3px ${INK.strong}` : 'none',
          zIndex: isPressed ? 3 : 'auto',
          ':hover': { filter: 'brightness(1.12)' },
          ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}`, zIndex: 3 },
          ...(isShort && { paddingLeft: 0, paddingRight: 0 }),
        })}
      >
        {!isShort && <OnlyIfItFits>{name}</OnlyIfItFits>}
      </button>
      {isShort && bar.isRun && (
        <span
          aria-hidden
          className={css({
            position: 'absolute',
            left: `${Math.max(right, position(bar.expected ?? 0, span))}%`,
            width: `calc(${room}% - 14px)`,
            marginLeft: '8px',
            top: `${(total - bar.lane - 1) * laneHeight + 14}px`,
            color: INK.strong,
            fontWeight: 600,
            pointerEvents: 'none',
          })}
        >
          <OnlyIfItFits>{name}</OnlyIfItFits>
        </span>
      )}
    </>
  );
}

/** One line of text. Without room for all of it, it moves to a second line that is never seen. */
function OnlyIfItFits({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <span
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
        height: '17px',
        overflow: 'hidden',
        fontSize: '13px',
        lineHeight: '17px',
      })}
    >
      <span className={css({ width: '1px', height: '17px' })} />
      <span className={css({ whiteSpace: 'nowrap' })}>{children}</span>
    </span>
  );
}

import { useStyletron } from 'baseui';

import { INK } from '../parts';
import { clock, clockWithSeconds, shortDay } from '../time';
import { axisOf, piecesOf } from './gantt-parts';
import { HATCH, stripes } from './grid-bars';
import { BAR_COLORS } from '../marks';
import { planOf } from './plan';
import { limitOf } from './scale';
import { PADDING } from './ui';

import type { PipelineDetail } from '../types';
import type { ChosenRun } from './chosen-run';
import type { PieceKind } from './gantt-parts';

const FILLS: Record<PieceKind, string> = {
  done: BAR_COLORS.succeeded,
  failed: BAR_COLORS.failed,
  stopped: BAR_COLORS.stopped,
  wait: HATCH,
  running: stripes(90),
  expected: 'transparent',
};

/** The run in one line, over the same run if every block took its usual time. */
export function RunStrip(props: { pipeline: PipelineDetail; chosen: ChosenRun; now: number }) {
  const [css] = useStyletron();
  const { pipeline, chosen, now } = props;
  const { run, blocks } = chosen;
  if (!run.started_at) return null;
  const zone = pipeline.timezone;
  const start = new Date(run.started_at).getTime();
  const pieces = blocks.flatMap((block) => piecesOf(block, now));
  const usual = blocks.every((block) => block.usual_seconds !== null)
    ? [...planOf(blocks, pipeline.connections).values()].map(({ from, to }) => ({
        from: start + from * 1000,
        to: start + to * 1000,
      }))
    : [];
  const last = Math.max(start + 1000, ...[...pieces, ...usual].map((piece) => piece.to));
  const limit = limitOf(run, pipeline.versions);
  const hasLimit = limit !== null && limit > start && limit - start < (last - start) * 3;
  const axis = axisOf(start, hasLimit ? Math.max(limit, last) : last);
  const x = (moment: number) => `${((moment - axis.from) / (axis.to - axis.from)) * 100}%`;
  const say = axis.hasSeconds ? clockWithSeconds : clock;
  // Two words side by side at most, so that they fit a narrow panel.
  const ticks = axis.ticks.filter((_, i) => i % Math.ceil(axis.ticks.length / 3) === 0);
  const line = (items: { from: number; to: number; fill: string }[], height: number) => (
    <span style={{ position: 'relative', height }}>
      {items.map((item, index) => (
        <span
          key={index}
          style={{
            position: 'absolute',
            top: 0,
            height,
            left: x(item.from),
            width: `max(3px, calc(${x(item.to)} - ${x(item.from)} - 1px))`,
            background: item.fill,
            borderRadius: 3,
          }}
        />
      ))}
    </span>
  );
  return (
    <div
      aria-hidden
      className={css({
        display: 'grid',
        gridTemplateColumns: '54px minmax(0, 1fr)',
        gap: '6px 10px',
        alignItems: 'center',
        padding: `2px ${PADDING}px 12px`,
        fontSize: '13px',
        lineHeight: '18px',
        color: INK.soft,
      })}
    >
      <strong className={css({ color: INK.strong })}>{shortDay(run.as_of)}</strong>
      <span className={css({ position: 'relative', display: 'grid' })}>
        {line(
          pieces.map((piece) => ({ ...piece, fill: FILLS[piece.kind] })),
          20
        )}
        {hasLimit && (
          <span
            style={{
              position: 'absolute',
              top: -4,
              height: usual.length ? 44 : 28,
              left: x(limit),
              borderLeft: `1.5px dashed ${INK.strong}`,
            }}
          />
        )}
      </span>
      {usual.length > 0 && (
        <>
          <span>Usual</span>
          {line(
            usual.map((piece) => ({ ...piece, fill: '#A9C6CE' })),
            10
          )}
        </>
      )}
      <span />
      <span className={css({ position: 'relative', height: '18px' })}>
        {ticks.map((tick, index) => (
          <span
            key={tick}
            style={{
              position: 'absolute',
              left: x(tick),
              transform: `translateX(${index === 0 ? '0' : tick === axis.to ? '-100%' : '-50%'})`,
              whiteSpace: 'nowrap',
            }}
          >
            {say(tick, zone)}
          </span>
        ))}
      </span>
    </div>
  );
}

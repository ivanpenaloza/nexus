import { memo, useMemo, useRef } from 'react';
import { useStyletron } from 'baseui';

import { TEXT_MUTED } from '../../theme/chart-colors';
import { formatOn, shareOf, valueAt, valueOf } from './recipe';

import type { KeyboardEvent, PointerEvent } from 'react';
import type { Axis, Box, Boxes, Tried } from './recipe';

const HEIGHT = 470;
const TOP = 84;
const BOTTOM = 430;
const SIDE = 60;
const STEP = 118;
/** The room between the settings and the KPIs. */
const GAP = 16;
/** How wide the part is that catches the pointer, around an axis. */
const REACH = 44;
const END = 10;

const INK = '#003746';
const OUT = '#c9d6da';
const POINTED = '#FF1B44';
const KEEP_EDGE = '#E4002B';
const KEEP_TEXT = '#b80023';

const place = (share: number) => BOTTOM - share * (BOTTOM - TOP);
/** The ends of an axis catch the pointer, so that "up to the top" is easy to say. */
const snap = (share: number) => (share > 0.94 ? 1 : share < 0.06 ? 0 : share);

/** From light to dark: the better the KPI, the darker the line. */
export function shade(share: number): string {
  const mix = [176, 208, 217].map((light, i) =>
    Math.round(light + ([0, 55, 70][i] - light) * share)
  );
  return `rgb(${mix.join(', ')})`;
}

/** Every run as a line through its settings and its KPIs. Dragging on an axis keeps a part. */
export function RecipeLines(props: {
  settings: Axis[];
  kpis: Axis[];
  colorBy: Axis;
  /** Best first. */
  runs: Tried[];
  passing: Set<string>;
  boxes: Boxes;
  onBoxes: (boxes: Boxes) => void;
  pointed: string | undefined;
  onPoint: (id: string | undefined) => void;
}) {
  const [css] = useStyletron();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ axis: Axis; from: number; pressed: number; hasMoved: boolean }>();
  const { settings, kpis, colorBy, runs, passing, boxes, onBoxes, pointed, onPoint } = props;

  const kpiStart = SIDE + settings.length * STEP + GAP;
  const width = kpiStart + (kpis.length - 1) * STEP + SIDE;
  const axes = useMemo(
    () => [
      ...settings.map((axis, i) => ({ axis, x: SIDE + i * STEP })),
      ...kpis.map((axis, i) => ({ axis, x: kpiStart + i * STEP })),
    ],
    [settings, kpis, kpiStart]
  );
  const lines = useMemo(
    () =>
      runs.map((run) => {
        const points = axes.flatMap(({ axis, x }) => {
          const value = valueOf(axis, run);
          return value === undefined ? [] : { x, y: place(shareOf(axis, value)) };
        });
        return {
          run,
          points,
          path: curve(points),
          color: shade(shareOf(colorBy, valueOf(colorBy, run)!)),
        };
      }),
    [runs, axes, colorBy]
  );
  // The best are drawn last, on top, and all the ones that pass above the rest.
  const drawn = useMemo(
    () =>
      [...lines]
        .reverse()
        .sort((a, b) => Number(passing.has(a.run.id)) - Number(passing.has(b.run.id))),
    [lines, passing]
  );
  const hot = lines.find((line) => line.run.id === pointed);

  const setBox = (axis: Axis, box: Box | undefined) => {
    const next = { ...boxes };
    if (!box || (box[0] <= 0 && box[1] >= 1)) delete next[axis.key];
    else next[axis.key] = box;
    onBoxes(next);
  };
  const shareAt = (event: PointerEvent) => {
    const frame = svg.current!.getBoundingClientRect();
    const y = ((event.clientY - frame.top) / frame.height) * HEIGHT;
    return Math.min(1, Math.max(0, (BOTTOM - y) / (BOTTOM - TOP)));
  };
  const start = (axis: Axis, event: PointerEvent) => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const share = shareAt(event);
    const box = boxes[axis.key];
    // Near an end of the box, that end moves and the other one stays.
    const near = (end: number) => Math.abs(end - share) * (BOTTOM - TOP) < END;
    const from = !box ? snap(share) : near(box[1]) ? box[0] : near(box[0]) ? box[1] : snap(share);
    drag.current = { axis, from, pressed: share, hasMoved: false };
    onPoint(undefined);
  };
  const move = (event: PointerEvent) => {
    const current = drag.current;
    if (!current) return;
    const at = shareAt(event);
    if (!current.hasMoved && Math.abs(at - current.pressed) < 0.015) return;
    current.hasMoved = true;
    const share = snap(at);
    setBox(current.axis, [Math.min(current.from, share), Math.max(current.from, share)]);
  };
  const stop = () => {
    // A press without a drag takes the box away.
    if (drag.current && !drag.current.hasMoved) setBox(drag.current.axis, undefined);
    drag.current = undefined;
  };

  return (
    <div className={css({ overflowX: 'auto' })}>
      <svg
        ref={svg}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="group"
        aria-label={`${runs.length} training runs, one line each, from their settings to their KPIs`}
        className={css({
          display: 'block',
          width: '100%',
          minWidth: `${Math.round(width * 0.76)}px`,
          userSelect: 'none',
        })}
      >
        <rect
          x={kpiStart - 70}
          width={width - kpiStart + 70}
          height={HEIGHT}
          rx="14"
          fill="#F6FAFB"
        />
        <g fontSize="13" fontWeight="600" fill={TEXT_MUTED}>
          <text x="8" y="18">
            Settings
          </text>
          <text x={kpiStart - 54} y="18">
            KPIs, better is always up
          </text>
        </g>
        {drawn.map(({ run, path, color }) => (
          <Line
            key={run.id}
            id={run.id}
            path={path}
            color={color}
            isIn={passing.has(run.id)}
            isDimmed={hot !== undefined}
            onPoint={onPoint}
          />
        ))}
        {hot && (
          <path
            d={hot.path}
            fill="none"
            stroke={POINTED}
            strokeWidth="5"
            strokeLinecap="round"
            pointerEvents="none"
          />
        )}
        {axes.map(({ axis, x }) => (
          <AxisLine
            key={axis.key}
            axis={axis}
            x={x}
            box={boxes[axis.key]}
            onBox={(box) => setBox(axis, box)}
            onDown={(event) => start(axis, event)}
            onMove={move}
            onUp={stop}
          />
        ))}
        {hot && (
          <g pointerEvents="none">
            {hot.points.map((p) => (
              <circle
                key={p.x}
                cx={p.x}
                cy={p.y}
                r="5"
                fill="#fff"
                stroke={INK}
                strokeWidth="2.5"
              />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}

/** A smooth line through the points. */
function curve(points: { x: number; y: number }[]): string {
  return points
    .map((p, i) => {
      if (!i) return `M${p.x} ${p.y.toFixed(1)}`;
      const before = points[i - 1];
      const bend = (p.x - before.x) * 0.44;
      return `C${before.x + bend} ${before.y.toFixed(1)} ${p.x - bend} ${p.y.toFixed(1)} ${p.x} ${p.y.toFixed(1)}`;
    })
    .join('');
}

const Line = memo(function Line(props: {
  id: string;
  path: string;
  color: string;
  isIn: boolean;
  isDimmed: boolean;
  onPoint: (id: string | undefined) => void;
}) {
  const { id, path, color, isIn, isDimmed, onPoint } = props;
  if (!isIn) return <path d={path} fill="none" stroke={OUT} strokeWidth="1" opacity="0.55" />;
  return (
    <g onPointerEnter={() => onPoint(id)} onPointerLeave={() => onPoint(undefined)}>
      <path d={path} fill="none" stroke="transparent" strokeWidth="12" />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
        opacity={isDimmed ? 0.18 : 0.9}
      />
    </g>
  );
});

const LONGEST_NAME = 17;

function AxisLine(props: {
  axis: Axis;
  x: number;
  box: Box | undefined;
  onBox: (box: Box | undefined) => void;
  onDown: (event: PointerEvent) => void;
  onMove: (event: PointerEvent) => void;
  onUp: () => void;
}) {
  const { axis, x, box, onBox } = props;
  const [css] = useStyletron();
  const [low, high] = box ?? [0, 1];
  const text = (share: number) => formatOn(axis, valueAt(axis, share));
  const name =
    axis.label.length > LONGEST_NAME ? `${axis.label.slice(0, LONGEST_NAME - 1)}…` : axis.label;

  const press = (end: 0 | 1, event: KeyboardEvent) => {
    const step = { ArrowUp: 0.05, ArrowDown: -0.05 }[event.key];
    if (step) {
      const moved = Math.min(1, Math.max(0, (end ? high : low) + step));
      onBox(end ? [Math.min(low, moved), moved] : [moved, Math.max(high, moved)]);
    } else if (event.key === 'Escape' || event.key === 'Delete') onBox(undefined);
    else return;
    event.preventDefault();
  };
  const handle = (end: 0 | 1) => (
    <rect
      x={x - 13}
      y={place(end ? high : low) - 2.5}
      width="26"
      height="5"
      rx="2.5"
      fill={KEEP_EDGE}
      role="slider"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={`${axis.label}, ${end ? 'top' : 'bottom'} of what is kept`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round((end ? high : low) * 100)}
      aria-valuetext={text(end ? high : low)}
      onKeyDown={(event) => press(end, event)}
      className={css({
        opacity: box ? 1 : 0,
        pointerEvents: 'none',
        outline: 'none',
        ':focus-visible': { opacity: 1, stroke: '#0B5CAD', strokeWidth: '3px' },
      })}
    />
  );
  const mark = { fontSize: 12, fontWeight: 700, fill: KEEP_TEXT, stroke: '#fff', strokeWidth: 4 };

  return (
    <g>
      <line x1={x} x2={x} y1={TOP} y2={BOTTOM} stroke={INK} strokeWidth="1.5" />
      <g textAnchor="middle" fontSize="12" fill={TEXT_MUTED}>
        <text x={x} y="48" fontSize="13" fontWeight="700" fill={INK}>
          {name}
          <title>{axis.label}</title>
        </text>
        <text x={x} y="70">
          {text(1)}
        </text>
        <text x={x} y="452">
          {text(0)}
        </text>
      </g>
      {box && (
        <g pointerEvents="none">
          <rect
            x={x - 11}
            y={place(high)}
            width="22"
            height={Math.max(4, place(low) - place(high))}
            rx="7"
            fill={POINTED}
            fillOpacity="0.16"
            stroke={KEEP_EDGE}
            strokeWidth="2"
          />
          {high < 0.995 && (
            <text x={x + 17} y={place(high) + 11} paintOrder="stroke" {...mark}>
              {text(high)}
            </text>
          )}
          {low > 0.005 && (
            <text x={x + 17} y={place(low) + 2} paintOrder="stroke" {...mark}>
              {text(low)}
            </text>
          )}
        </g>
      )}
      {/* Only the axes stop a finger from scrolling the page. */}
      <rect
        data-axis={axis.key}
        x={x - REACH / 2}
        y={TOP - 14}
        width={REACH}
        height={BOTTOM - TOP + 28}
        fill="transparent"
        onPointerDown={props.onDown}
        onPointerMove={props.onMove}
        onPointerUp={props.onUp}
        onPointerCancel={props.onUp}
        className={css({ cursor: 'ns-resize', touchAction: 'none' })}
      />
      {handle(1)}
      {handle(0)}
    </g>
  );
}

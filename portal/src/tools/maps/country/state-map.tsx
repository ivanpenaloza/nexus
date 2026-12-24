import { useRef } from 'react';
import { useStyletron } from 'baseui';

import { ABSENT_COLOR, CHOSEN_COLOR, HATCH_ID, Mark } from '../marks';
import shapes from './state-shapes.json';

import type { KeyboardEvent } from 'react';
import type { StateRow } from '../places';

const WIDTH = 1000;
const { height: HEIGHT, inset: INSET } = shapes;
// cast: the JSON lists every code as its own key; the map looks them up by code
const PATHS = shapes.paths as Record<string, string>;
const CENTRES = shapes.centres as unknown as Record<string, [number, number]>;
const [[LEFT, TOP], [RIGHT, BOTTOM]] = INSET;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** The closest state in a direction; one to the side counts as further away. */
function neighbour(code: string, [dx, dy]: [number, number]): string | undefined {
  const [x, y] = CENTRES[code];
  let best: { code: string; distance: number } | undefined;
  for (const [other, [ox, oy]] of Object.entries(CENTRES)) {
    const along = (ox - x) * dx + (oy - y) * dy;
    const across = Math.abs((ox - x) * dy) + Math.abs((oy - y) * dx);
    if (along <= 0 || across > along * 2) continue;
    const distance = along + across * 2;
    if (!best || distance < best.distance) best = { code: other, distance };
  }
  return best?.code;
}

type Props = {
  label: string;
  rows: StateRow[];
  chosen: string;
  hovered: string | undefined;
  colorFor: (row: StateRow) => string;
  valueFor: (row: StateRow) => string;
  detailFor: (row: StateRow) => string;
  onChoose: (code: string) => void;
  onHover: (code: string | undefined) => void;
};

/** The 32 states as one radio group: Tab reaches it and the arrow keys walk the map. */
export default function StateMap(props: Props) {
  const [css, theme] = useStyletron();
  const group = useRef<SVGSVGElement>(null);
  const { rows, chosen, hovered } = props;
  const row = rows.find((r) => r.code === chosen);
  const tip = hovered !== chosen ? rows.find((r) => r.code === hovered) : undefined;

  const handleKey = (event: KeyboardEvent) => {
    const direction = ARROWS[event.key];
    if (!direction) return;
    event.preventDefault();
    const next = neighbour(chosen, direction);
    if (!next) return;
    props.onChoose(next);
    group.current
      ?.querySelector<SVGPathElement>(`[data-state="${next}"]`)
      ?.focus({ preventScroll: true });
  };

  const shape = css({
    cursor: 'pointer',
    stroke: '#ffffff',
    strokeWidth: '1.2px',
    strokeLinejoin: 'round',
    vectorEffect: 'non-scaling-stroke',
    transition: 'fill .35s',
    outline: 'none',
    '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
  });
  const paint = (r: StateRow) => {
    if (r.status === 'absent') return { fill: ABSENT_COLOR, stroke: '#93A8AF' };
    return { fill: r.status === 'few' ? `url(#${HATCH_ID})` : props.colorFor(r) };
  };
  const pointer = (code: string) => ({
    onClick: () => props.onChoose(code),
    onMouseEnter: () => props.onHover(code),
    onMouseLeave: () => props.onHover(undefined),
  });
  const outline = (code: string | undefined, color: string, width: number) =>
    code &&
    [
      ['#ffffff', width + 3],
      [color, width],
    ].map(([stroke, strokeWidth]) => (
      <path
        key={stroke}
        d={PATHS[code]}
        fill="none"
        stroke={String(stroke)}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        pointerEvents="none"
      />
    ));
  const outlines = (
    <>
      {hovered !== chosen && outline(hovered, '#0B2A33', 2.4)}
      {outline(chosen, CHOSEN_COLOR, 3.6)}
    </>
  );

  /** Puts a box over a state, moved sideways so that it never leaves the map. */
  const above = (code: string) => {
    const [x, y] = CENTRES[code];
    const left = (x / WIDTH) * 100;
    const isBelow = y < HEIGHT * 0.2;
    return {
      position: 'absolute',
      left: `${left}%`,
      top: `${((y + (isBelow ? 24 : -24)) / HEIGHT) * 100}%`,
      transform: `translate(-${left}%, ${isBelow ? '0' : '-100%'})`,
      pointerEvents: 'none',
      whiteSpace: 'nowrap',
      fontSize: '13px',
      lineHeight: '18px',
    } as const;
  };

  return (
    <>
      <div className={css({ position: 'relative' })}>
        <svg
          ref={group}
          role="radiogroup"
          aria-label={props.label}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          onKeyDown={handleKey}
          className={css({
            display: 'block',
            width: '100%',
            height: 'auto',
            borderRadius: '12px',
            ':has(:focus-visible)': { outline: `3px solid ${CHOSEN_COLOR}`, outlineOffset: '-3px' },
          })}
        >
          <defs>
            <pattern
              id={HATCH_ID}
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="7" height="7" fill="#F4F6F7" />
              <rect width="2.4" height="7" fill="#93A8AF" />
            </pattern>
          </defs>
          {rows.map((r) => (
            <path
              key={r.code}
              data-state={r.code}
              d={PATHS[r.code]}
              className={shape}
              style={paint(r)}
              role="radio"
              aria-checked={r.code === chosen}
              aria-label={[r.name, props.valueFor(r), props.detailFor(r)].join(', ')}
              tabIndex={r.code === chosen ? 0 : -1}
              {...pointer(r.code)}
            />
          ))}
          <rect
            x={LEFT}
            y={TOP}
            width={RIGHT - LEFT}
            height={BOTTOM - TOP}
            rx="6"
            fill="none"
            stroke="#4A6A73"
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
          {outlines}
        </svg>
        {row && (
          <div
            aria-hidden
            className={css({
              ...above(row.code),
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '3px 8px',
              borderRadius: '8px',
              fontWeight: 700,
              color: theme.colors.contentPrimary,
              backgroundColor: theme.colors.backgroundPrimary,
              boxShadow: '0 0 0 1px #BCD2D9',
            })}
          >
            {row.missesLimit && <Mark kind="warning" />}
            {row.name} {row.status === 'measured' && props.valueFor(row)}
          </div>
        )}
        {tip && (
          <div
            aria-hidden
            className={css({
              ...above(tip.code),
              zIndex: 2,
              padding: '9px 12px',
              borderRadius: '10px',
              color: '#ffffff',
              backgroundColor: '#003746',
              boxShadow: theme.lighting.shadow700,
            })}
          >
            <strong className={css({ display: 'block', fontSize: '16px', lineHeight: '21px' })}>
              {tip.name}
            </strong>
            {props.valueFor(tip)}
            <span className={css({ display: 'block', color: '#CFE3E8' })}>
              {props.detailFor(tip)}
            </span>
          </div>
        )}
      </div>
      {/* The small states of the centre again, larger, for the mouse; hidden from readers. */}
      <div
        aria-hidden
        className={css({
          position: 'absolute',
          left: '14px',
          bottom: '14px',
          width: '29%',
          overflow: 'hidden',
          borderRadius: '12px',
          backgroundColor: '#ffffff',
          boxShadow: '0 0 0 1px #BCD2D9',
          '@media (max-width: 760px)': { position: 'static', width: 'auto', margin: '12px 14px' },
        })}
      >
        <svg
          viewBox={`${LEFT} ${TOP} ${RIGHT - LEFT} ${BOTTOM - TOP}`}
          className={css({
            display: 'block',
            width: '100%',
            height: 'auto',
            backgroundColor: '#F3F8FA',
          })}
        >
          {rows.map((r) => (
            <path
              key={r.code}
              d={PATHS[r.code]}
              className={shape}
              style={paint(r)}
              {...pointer(r.code)}
            />
          ))}
          {outlines}
        </svg>
        <div
          className={css({
            padding: '5px 10px',
            fontSize: '13px',
            lineHeight: '18px',
            color: '#3D5C65',
          })}
        >
          The centre, enlarged
        </div>
      </div>
    </>
  );
}

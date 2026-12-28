import { useId } from 'react';
import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { HEIGHT, WIDTH, WIRES } from './parts';
import { LogoTiles } from './technologies';

import type { ReactNode } from 'react';
import type { StyleObject } from 'styletron-react';
import type { Part, PartKind } from './parts';

const ON = '#0972D3';
const WIRE = '#6B8C97';
const SOFT = '#4A626B';
const SURFACE: Record<Exclude<PartKind, 'store'>, { fill: string; edge: string }> = {
  source: { fill: '#FFFFFF', edge: '#BCD3DA' },
  job: { fill: '#EAF3FC', edge: '#9CC3E6' },
  tool: { fill: '#E6F4EC', edge: '#BCD3DA' },
};

export type Zone = { name: string; to: string; box: Part['box'] };

/** The whole system. Pressing a part says what it is; the name of a zone opens its screen. */
export function Drawing(props: {
  zones: Zone[];
  parts: Part[];
  lit: (part: string) => boolean;
  litWires: string[];
  onLook: (part: string) => void;
}) {
  const [css] = useStyletron();
  const id = useId();
  // What is lit is drawn last, over the others.
  const wires = [...WIRES].sort(
    (a, b) => Number(props.litWires.includes(a.id)) - Number(props.litWires.includes(b.id))
  );
  return (
    // Not wider than the page: on a small screen the drawing moves under the finger.
    <div className={css({ overflowX: 'auto', padding: '4px 0 12px' })}>
      <div style={{ position: 'relative', width: WIDTH, height: HEIGHT }}>
        {props.zones.map((zone) => (
          <Frame key={zone.name} box={zone.box}>
            <Link
              to={zone.to}
              className={css({
                color: NEXUS_PALETTE.teal800,
                fontSize: '18px',
                fontWeight: 700,
                textUnderlineOffset: '3px',
                ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}` },
              })}
            >
              {zone.name}
            </Link>
          </Frame>
        ))}
        <Frame box={{ left: 700, top: 326, width: 640, height: 236 }} isStore>
          <b style={{ fontSize: 16, color: NEXUS_PALETTE.teal800 }}>Feature store</b>
        </Frame>
        {[716, 1110].map((left) => (
          <span
            key={left}
            aria-hidden
            style={{
              position: 'absolute',
              left,
              top: 64,
              width: 16,
              height: 198,
              borderRadius: 8,
              backgroundColor: '#9DB4BC',
            }}
          />
        ))}
        <svg
          aria-hidden
          width={WIDTH}
          height={HEIGHT}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          style={{ position: 'absolute', inset: 0 }}
        >
          <defs>
            {[
              ['off', WIRE, 11],
              ['on', ON, 4],
            ].map(([name, color, size]) => (
              <marker
                key={name}
                id={`${id}${name}`}
                viewBox="0 0 10 8"
                refX="9"
                refY="4"
                markerWidth={size}
                markerHeight={size}
                markerUnits={name === 'on' ? 'strokeWidth' : 'userSpaceOnUse'}
                orient="auto-start-reverse"
              >
                <path d="M0 0L10 4L0 8Z" fill={color as string} />
              </marker>
            ))}
          </defs>
          {wires.map((wire) => {
            const isOn = props.litWires.includes(wire.id);
            return (
              <path
                key={wire.id}
                data-wire={wire.id}
                d={wire.d}
                fill="none"
                stroke={isOn ? ON : WIRE}
                strokeWidth={isOn ? 3.5 : 1.8}
                strokeDasharray={isOn ? '8 6' : wire.isDashed ? '6 5' : undefined}
                markerEnd={`url(#${id}${isOn ? 'on' : 'off'})`}
                className={isOn ? css(FLOWING) : undefined}
              />
            );
          })}
        </svg>
        {props.parts.map((part) => (
          <PartButton
            key={part.id}
            part={part}
            isOn={props.lit(part.id)}
            onLook={() => props.onLook(part.id)}
          />
        ))}
        <Note left={495} top={470}>
          New model
        </Note>
        <Note left={1020} top={582}>
          The same features
        </Note>
        <Note left={24} top={778}>
          If the KPIs fall, train again
        </Note>
        <Note left={612} top={366}>
          Training
          <br />
          data
        </Note>
        <Note left={716} top={526}>
          Each version is kept, and every model of the project can use the same features.
        </Note>
      </div>
    </div>
  );
}

/** The line moves in the direction of the data, unless the person asked for less movement. */
export const FLOWING: StyleObject = {
  animationDuration: '.7s',
  animationIterationCount: 'infinite',
  animationTimingFunction: 'linear',
  // A name of keyframes, which styletron makes from an object.
  animationName: { to: { strokeDashoffset: '-28px' } },
  '@media (prefers-reduced-motion: reduce)': { animationDuration: '0s' },
};

function Frame(props: { box: Part['box']; isStore?: boolean; children: ReactNode }) {
  return (
    <div
      style={{
        position: 'absolute',
        ...props.box,
        boxSizing: 'border-box',
        padding: props.isStore ? '8px 16px' : '10px 18px',
        border: props.isStore ? `2px dashed ${WIRE}` : `2px solid ${NEXUS_PALETTE.teal800}`,
        borderRadius: props.isStore ? 12 : 14,
        backgroundColor: props.isStore ? '#F6FAFB' : '#FFFFFF',
      }}
    >
      {props.children}
    </div>
  );
}

function Note(props: { left: number; top: number; children: ReactNode }) {
  const { left, top, children } = props;
  const text = { fontSize: 13, lineHeight: '17px', color: SOFT, whiteSpace: 'nowrap' } as const;
  return <div style={{ position: 'absolute', left, top, ...text }}>{children}</div>;
}

function PartButton(props: { part: Part; isOn: boolean; onLook: () => void }) {
  const [css] = useStyletron();
  const { part, isOn, onLook } = props;
  const isStore = part.kind === 'store';
  const uses = part.uses ?? [];
  // With several logos they take the whole upper edge, and the words go under them.
  const isWide = uses.length > 1;
  const { fill, edge } = SURFACE[part.kind === 'store' ? 'source' : part.kind];
  const line = isOn ? `3px solid ${ON}` : `1px ${part.isBuilt ? 'solid' : 'dashed'} ${edge}`;
  return (
    <button
      type="button"
      data-part={part.id}
      aria-pressed={isOn}
      onClick={onLook}
      style={{ ...part.box }}
      className={css({
        position: 'absolute',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: isStore ? 'flex-start' : isWide ? 'flex-end' : 'center',
        gap: '1px',
        padding: isStore
          ? 0
          : isWide
            ? isOn
              ? '0 6px 8px'
              : '0 8px 10px'
            : isOn
              ? '2px 6px'
              : '4px 8px',
        border: isStore ? 0 : line,
        borderRadius: '12px',
        backgroundColor: isStore ? 'transparent' : fill,
        fontFamily: 'inherit',
        textAlign: 'center',
        whiteSpace: isStore ? 'nowrap' : 'normal',
        cursor: 'pointer',
        ':hover': { filter: 'brightness(.97)' },
        ':focus-visible': { outline: `3px solid ${NEXUS_PALETTE.teal500}`, outlineOffset: '2px' },
      })}
    >
      {isStore && <Drum color={isOn ? ON : NEXUS_PALETTE.teal800} />}
      <span
        className={css({
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontSize: '15px',
          lineHeight: '20px',
          fontWeight: 700,
          color: part.isBuilt ? NEXUS_PALETTE.teal800 : SOFT,
        })}
      >
        {part.name}
      </span>
      <span className={css({ fontSize: '13px', lineHeight: '17px', color: SOFT })}>
        {part.small}
      </span>
      {uses.length > 0 && (
        // On the upper right corner, also of the drum, over the edge.
        <span
          style={{
            position: 'absolute',
            top: isStore ? -22 : -20,
            ...(isStore ? { left: 88 } : { right: isWide ? 8 : -16 }),
            display: 'flex',
            gap: 6,
          }}
        >
          <LogoTiles uses={uses} />
        </span>
      )}
    </button>
  );
}

function Drum({ color }: { color: string }) {
  return (
    <svg width="72" height="66" viewBox="0 0 72 66" aria-hidden style={{ flexShrink: 0 }}>
      <path d="M1 11v44c0 13 70 13 70 0V11z" fill={color} />
      <path
        d="M1 27c0 13 70 13 70 0M1 42c0 13 70 13 70 0"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.5"
      />
      <ellipse cx="36" cy="11" rx="35" ry="10" fill={color} stroke="#FFFFFF" strokeWidth="2.5" />
    </svg>
  );
}

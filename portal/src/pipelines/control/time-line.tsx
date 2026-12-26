import { useStyletron } from 'baseui';
import { useId } from 'react';

import { INK } from '../parts';
import { clock, clockWithSeconds } from '../time';
import { scaleOf } from './plan';
import { NARROW } from './ui';

import type { Lane } from './plan';

const ROW = 40;
const TOP = 26;

type Props = { lanes: Lane[]; now: number; zone: string; heldWhy: string };

/** What runs now, what waits and what is about to be started, beside the clock. */
export function TimeLine({ lanes, now, zone, heldWhy }: Props) {
  const [css] = useStyletron();
  const hatch = useId();
  const { from, to, step, ticks } = scaleOf(lanes, now);
  const place = (at: number) => ((at - from) / (to - from)) * 100;
  const tickAt = (moment: number) => (step < 60_000 ? clockWithSeconds : clock)(moment, zone);
  const at = (moment: number) => (step < 300_000 ? clockWithSeconds : clock)(moment, zone);
  const base = TOP + lanes.length * ROW;
  const words = lanes.map((lane) => {
    if (lane.kind === 'held') return `${lane.name}, ${heldWhy}`;
    if (lane.kind === 'going') return `${lane.name}, ends about ${at(lane.end)}`;
    return `${lane.name}, ${at(lane.start)} to ${at(lane.end)}`;
  });
  return (
    <svg
      role="img"
      aria-label={`Time line. ${words.join('. ')}`}
      width="100%"
      height={base + 22}
      style={{ display: 'block', overflow: 'visible', fontSize: 13, fontFamily: 'inherit' }}
    >
      <defs>
        <pattern
          id={hatch}
          width="8"
          height="8"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="8" height="8" fill="#DCE9F7" />
          <rect width="4" height="8" fill="#A9C8EA" />
        </pattern>
      </defs>
      {ticks.map((tick, i) => (
        <g key={tick}>
          <line x1={`${place(tick)}%`} x2={`${place(tick)}%`} y1={14} y2={base} stroke="#E3ECEE" />
          <text
            x={`${place(tick)}%`}
            y={base + 17}
            textAnchor={anchorOf(place(tick))}
            fill={INK.faint}
            className={
              i % 2 && ticks.length > 4 ? css({ [NARROW]: { display: 'none' } }) : undefined
            }
          >
            {tickAt(tick)}
          </text>
        </g>
      ))}
      {lanes.map((lane, i) => (
        <LaneRow
          key={i}
          lane={lane}
          word={words[i]}
          y={TOP + i * ROW}
          now={now}
          place={place}
          hatch={hatch}
        />
      ))}
      <line x1={`${place(now)}%`} x2={`${place(now)}%`} y1={14} y2={22} stroke={INK.strong} />
      <text
        x={`${place(now)}%`}
        y={10}
        textAnchor={anchorOf(place(now), 8)}
        fill={INK.strong}
        fontWeight={700}
      >
        Now {at(now)}
      </text>
    </svg>
  );
}

const anchorOf = (percent: number, edge = 3) =>
  percent < edge ? 'start' : percent > 100 - edge ? 'end' : 'middle';

function LaneRow(props: {
  lane: Lane;
  word: string;
  y: number;
  now: number;
  place: (at: number) => number;
  hatch: string;
}) {
  const { lane, y, now, place } = props;
  const [start, end] = [place(lane.start), place(lane.end)];
  const isRight = start > 40;
  const bar = { y: y + 19, height: 14, rx: 4 };
  const share = (end - start) / lane.parts;
  return (
    <>
      <text
        x={`${isRight ? Math.max(end, 60) : start}%`}
        y={y + 12}
        textAnchor={isRight ? 'end' : 'start'}
        fill={INK.strong}
        fontWeight={600}
        style={{ paintOrder: 'stroke', stroke: '#FAFCFD', strokeWidth: 4 }}
      >
        {props.word}
      </text>
      {lane.kind === 'going' && (
        <>
          <rect {...bar} x={`${start}%`} width={`${end - start}%`} fill={`url(#${props.hatch})`} />
          <rect
            {...bar}
            x={`${start}%`}
            width={`${Math.max(0.4, place(now) - start)}%`}
            fill="#0B5CAD"
          />
        </>
      )}
      {(lane.kind === 'next' || lane.kind === 'mine') &&
        Array.from({ length: lane.parts }, (_, i) => (
          <rect
            key={i}
            {...bar}
            x={`${start + share * i}%`}
            width={`${Math.max(0.3, share - (lane.parts > 1 ? 0.35 : 0))}%`}
            fill={lane.kind === 'mine' ? '#BFDDE2' : '#E1F0F2'}
            stroke="#00707F"
            strokeWidth={1.5}
          />
        ))}
      <line
        x1={`${place(now)}%`}
        x2={`${place(now)}%`}
        y1={y + 15}
        y2={y + 37}
        stroke={INK.strong}
        strokeWidth={2}
      />
    </>
  );
}

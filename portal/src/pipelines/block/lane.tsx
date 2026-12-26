import { useId } from 'react';

import { INK } from '../parts';

/** Part of a bar. `hatched` stands for waiting. */
export type Segment = {
  from: number;
  to: number;
  color: string | 'hatched';
  /** Written inside, when it fits. */
  text?: string;
  title: string;
};

type Props = {
  title: string;
  /** The drawing in words. */
  about: string;
  from: number;
  to: number;
  ticks: { at: number; text: string }[];
  segments: Segment[];
  limit?: { at: number; text: string };
  /** The part until here is allowed. */
  allowedTo?: number;
  /** Written after the last segment. */
  total?: string;
  legend?: { color: string; text: string }[];
};

const anchorOf = (percent: number, edge = 4) =>
  percent < edge ? 'start' : percent > 100 - edge ? 'end' : 'middle';

/** One bar against a scale, with a limit: a share of rows, or time. */
export function Lane(props: Props) {
  const { from, to, segments, limit, legend } = props;
  const hatch = useId();
  const place = (at: number) => Math.min(100, Math.max(0, ((at - from) / (to - from)) * 100));
  const last = segments[segments.length - 1];
  return (
    <figure style={{ margin: 0, minWidth: 0 }}>
      <figcaption style={{ paddingBottom: 4, fontSize: 14, lineHeight: '20px', fontWeight: 600 }}>
        {props.title}
      </figcaption>
      <svg
        role="img"
        aria-label={props.about}
        width="100%"
        height={88}
        style={{ display: 'block', overflow: 'visible', fontSize: 13, fontFamily: 'inherit' }}
      >
        <defs>
          <pattern
            id={hatch}
            width="7"
            height="7"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="7" height="7" fill="#E7F0F3" />
            <rect width="3" height="7" fill="#C6D8DE" />
          </pattern>
        </defs>
        <rect x="0" y={30} width="100%" height={28} rx={4} fill="#EDF2F4" />
        {props.allowedTo !== undefined && (
          <rect
            x="0"
            y={30}
            width={`${place(props.allowedTo)}%`}
            height={28}
            rx={4}
            fill="#CFE5E8"
          />
        )}
        {props.ticks.map(({ at, text }) => (
          <g key={at}>
            <line x1={`${place(at)}%`} x2={`${place(at)}%`} y1={58} y2={64} stroke="#A9BEC5" />
            <text x={`${place(at)}%`} y={80} textAnchor={anchorOf(place(at))} fill={INK.faint}>
              {text}
            </text>
          </g>
        ))}
        {segments.map((segment) => {
          const [start, end] = [place(segment.from), place(segment.to)];
          const isHatched = segment.color === 'hatched';
          return (
            <g key={segment.from}>
              <rect
                x={`${start}%`}
                y={33}
                width={`${Math.max(0.4, end - start)}%`}
                height={22}
                rx={2}
                fill={isHatched ? `url(#${hatch})` : segment.color}
              >
                <title>{segment.title}</title>
              </rect>
              {segment.text && end - start > 16 && (
                <text
                  x={`${start + 1.2}%`}
                  y={49}
                  fill={isHatched ? INK.strong : '#FFFFFF'}
                  fontWeight={700}
                >
                  {segment.text}
                </text>
              )}
            </g>
          );
        })}
        {props.total && last && (
          <text x={`${place(last.to) + 1.2}%`} y={49} fill={INK.strong} fontWeight={700}>
            {props.total}
          </text>
        )}
        {limit && (
          <>
            <line
              x1={`${place(limit.at)}%`}
              x2={`${place(limit.at)}%`}
              y1={30}
              y2={58}
              stroke="#FFFFFF"
              strokeWidth={5}
            />
            <line
              x1={`${place(limit.at)}%`}
              x2={`${place(limit.at)}%`}
              y1={20}
              y2={64}
              stroke={INK.strong}
              strokeWidth={1.5}
              strokeDasharray="3 3"
            />
            <text
              x={`${place(limit.at)}%`}
              y={14}
              textAnchor={anchorOf(place(limit.at), 14)}
              fill={INK.strong}
              fontWeight={600}
            >
              {limit.text}
            </text>
          </>
        )}
      </svg>
      {legend && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '4px 16px',
            paddingTop: 4,
            fontSize: 14,
          }}
        >
          {legend.map(({ color, text }) => (
            <span key={text} style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <span
                aria-hidden
                style={{ width: 11, height: 11, borderRadius: 3, backgroundColor: color }}
              />
              {text}
            </span>
          ))}
        </div>
      )}
    </figure>
  );
}

/** A round step so that about four of them reach `most`. */
export function stepOf(most: number, steps: number[]): number {
  return steps.find((step) => most / step <= 5) ?? most / 4;
}

export const ticksOf = (to: number, step: number) =>
  Array.from({ length: Math.round(to / step) + 1 }, (_, i) => i * step);

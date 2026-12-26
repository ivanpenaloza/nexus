import { SERIES } from '../theme/chart-colors';

import type { ReactNode } from 'react';
import type { ComparisonChart } from '../api/types';

const [BLUE, ORANGE, GREEN] = SERIES;
const INK = '#003746';
const LINE = '#b9cfd6';

const bar = (x: number, y: number, width: number, color: string) => (
  <rect key={`${x}|${y}`} x={x} y={y} width={width} height="9" rx="3" fill={color} />
);
const path = (d: string, color: string, dash?: string) => (
  <path
    key={d}
    d={d}
    fill="none"
    stroke={color}
    strokeWidth="3"
    strokeLinecap="round"
    strokeDasharray={dash}
  />
);
const dot = (x: number, y: number, color: string, size = 6) => (
  <circle key={`${x}|${y}`} cx={x} cy={y} r={size} fill={color} stroke="#fff" strokeWidth="2" />
);
const corner = path('M36 18V114H214', LINE);

const recipeLines: [string, string][] = [
  ['M30 30C55 30 65 90 90 90S125 40 150 40 185 92 210 92', '#c9d6da'],
  ['M30 104C55 104 65 40 90 40S125 100 150 100 185 78 210 78', '#c9d6da'],
  ['M30 82C55 82 65 28 90 28S125 74 150 74 185 34 210 34', '#5f9aa9'],
  ['M30 92C55 92 65 58 90 58S125 88 150 88 185 26 210 26', INK],
  ['M30 70C55 70 65 48 90 48S125 60 150 60 185 30 210 30', '#2a6a7a'],
];

/** A small drawing of each chart, for choosing one by how it looks. */
const PICTURES: Record<ComparisonChart, ReactNode> = {
  kpis: [24, 56, 88].flatMap((y, i) => [
    bar(30, y, 176 - i * 34, BLUE),
    bar(30, y + 12, 150 - i * 14, ORANGE),
  ]),
  curves: (
    <>
      {corner}
      {path('M36 114L214 18', LINE, '4 7')}
      {path('M36 114C48 48 104 24 214 18', BLUE)}
      {path('M36 114C62 66 122 34 214 18', ORANGE)}
    </>
  ),
  luck: (
    <>
      {path('M120 16V118', INK)}
      {bar(140, 28, 62, '#92beef')}
      {dot(171, 32.5, BLUE)}
      {bar(92, 62, 62, '#c4cdd0')}
      {dot(123, 66.5, '#8a9ba1')}
      {bar(40, 96, 56, '#f9b897')}
      {dot(68, 100.5, ORANGE)}
    </>
  ),
  settings: [26, 56, 86].flatMap((y, i) => [
    <rect key={y} x="24" y={y} width="52" height="8" rx="4" fill={LINE} />,
    bar(92, y, 26 + i * 12, BLUE),
    bar(162, y, 54 - i * 14, ORANGE),
  ]),
  learning: (
    <>
      {corner}
      {path('M36 24C60 84 110 98 214 106', BLUE, '2 7')}
      {path('M36 24C60 66 110 78 214 76', BLUE)}
      {path('M36 34C70 92 120 104 214 112', ORANGE, '2 7')}
      {path('M36 34C70 82 120 92 214 90', ORANGE)}
    </>
  ),
  recipe: (
    <>
      {recipeLines.map(([d, color]) => path(d, color))}
      {[30, 90, 150, 210].map((x) => (
        <path key={x} d={`M${x} 18V116`} stroke={INK} strokeWidth="1.5" />
      ))}
      <rect
        x="203"
        y="20"
        width="14"
        height="22"
        rx="4"
        fill="#FF1B44"
        fillOpacity="0.2"
        stroke="#E4002B"
        strokeWidth="2"
      />
    </>
  ),
  history: (
    <>
      {corner}
      {path('M36 92H214', '#b80023', '6 6')}
      {path('M42 40L76 48 110 56 144 72 178 84', ORANGE)}
      {path('M110 38L144 34 178 36 208 30', BLUE)}
      {dot(178, 84, ORANGE, 8)}
      {dot(208, 30, BLUE, 8)}
    </>
  ),
  parallel: (
    <>
      {[30, 75, 120, 165, 210].map((x) => (
        <path key={x} d={`M${x} 18V116`} stroke={LINE} strokeWidth="3" />
      ))}
      {path('M30 32L75 50 120 24 165 88 210 30', BLUE)}
      {path('M30 80L75 24 120 74 165 40 210 100', ORANGE)}
      {path('M30 106L75 98 120 108 165 104 210 76', GREEN)}
    </>
  ),
  scatter: (
    <>
      {corner}
      {dot(80, 44, BLUE, 10)}
      {dot(130, 66, ORANGE, 10)}
      {dot(180, 92, GREEN, 10)}
    </>
  ),
  confusion: ['#003746', '#b0d0d9', '#dae9ee', '#4f8796'].map((color, i) => (
    <rect
      key={color}
      x={i % 2 ? 122 : 62}
      y={i < 2 ? 14 : 70}
      width="56"
      height="52"
      rx="5"
      fill={color}
    />
  )),
  table: [20, 44, 68, 92].flatMap((y, i) => [
    <rect key={y} x="24" y={y} width="192" height="20" rx="4" fill={i ? '#fff' : LINE} />,
    <rect key={`a${y}`} x="32" y={y + 7} width="58" height="6" rx="3" fill={i ? LINE : INK} />,
    <rect key={`b${y}`} x="122" y={y + 7} width="32" height="6" rx="3" fill={INK} />,
    <rect key={`c${y}`} x="174" y={y + 7} width="32" height="6" rx="3" fill={INK} />,
  ]),
};

export function ChartPicture({ kind }: { kind: ComparisonChart }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 240 135"
      style={{ display: 'block', width: '100%', background: '#F1F8F9' }}
    >
      {PICTURES[kind]}
    </svg>
  );
}

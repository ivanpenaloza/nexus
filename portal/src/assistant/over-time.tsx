import { useMemo, useState } from 'react';
import { useStyletron } from 'baseui';

import { dayParts, formatKpi, formatPeriod } from '../components/format';
import { TextLink } from '../components/text-link';
import { GRID, REFERENCE_LINE, SERIES, TEXT, TEXT_MUTED } from '../theme/chart-colors';
import { Frame, Quiet } from './card-frame';
import { shortNames } from './version-names';

import type { KeyboardEvent, PointerEvent } from 'react';
import type { OverTimeCard } from './types';

const WIDTH = 370;
const HEIGHT = 208;
const PLOT = { left: 46, right: WIDTH - 30, top: 10, bottom: HEIGHT - 26 };
const MOST_DAYS = 5; // written under the chart
const LINE = 15; // so that two names at the end of their lines do not touch
const FEW = 4;

type Point = { id: number; day: string; period: string; value: number | null };
type VersionLine = { name: string; short: string; colour: string; points: Point[] };

/** A line for each version, with every evaluation of the period in it. */
export function OverTime({ card }: { card: OverTimeCard }) {
  const [css, theme] = useStyletron();
  const [chosen, setChosen] = useState(card.kpis[0].name);
  const [pointed, setPointed] = useState<number>();
  const kpi = card.kpis.find((one) => one.name === chosen) ?? card.kpis[0];
  const lines = useMemo(() => toLines(card, kpi.values), [card, kpi]);
  const days = useMemo(
    () => [...new Set(lines.flatMap(({ points }) => points.map(({ day }) => day)))].sort(),
    [lines]
  );
  const at = Math.min(pointed ?? days.length - 1, days.length - 1);
  const here = lines.map((line) => ({
    line,
    points: line.points.filter((p) => p.day === days[at]),
  }));
  const period = here.flatMap(({ points }) => points)[0].period;
  const read = (points: Point[]) =>
    points.length
      ? points.map(({ value }) => formatKpi(value, kpi.unit)).join(', ')
      : 'not measured';

  const move = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setPointed(Math.min(days.length - 1, Math.max(0, at + step)));
  };

  return (
    <Frame title={card.title}>
      <Quiet>
        Test data. Compare the versions on the same days: each period has its own records.
      </Quiet>
      <label className={css({ display: 'flex', alignItems: 'center', gap: '10px' })}>
        KPI
        <select
          value={kpi.name}
          onChange={(event) => setChosen(event.target.value)}
          className={css({
            flex: '1 1 0',
            minWidth: 0,
            minHeight: '40px',
            padding: '0 10px',
            border: '1px solid #A9C6CE',
            borderRadius: '10px',
            backgroundColor: theme.colors.backgroundPrimary,
            fontFamily: 'inherit',
            fontSize: '15px',
            color: 'inherit',
            ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
          })}
        >
          {card.kpis.map((one) => (
            <option key={one.name} value={one.name}>
              {one.label}
              {one.higher_is_better ? '' : ' (lower is better)'}
            </option>
          ))}
        </select>
      </label>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${kpi.label} over time`}
        aria-valuemin={1}
        aria-valuemax={days.length}
        aria-valuenow={at + 1}
        aria-valuetext={`${period}: ${here
          .map(({ line, points }) => `${line.name} ${read(points)}`)
          .join(', ')}`}
        onKeyDown={move}
        className={css({
          borderRadius: '8px',
          touchAction: 'pan-y',
          ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
        })}
      >
        <Drawing lines={lines} days={days} at={at} unit={kpi.unit} onPoint={setPointed} />
      </div>
      <div>
        <Quiet>{period}</Quiet>
        <ul className={css({ margin: '4px 0 0', padding: 0, listStyle: 'none' })}>
          {here.map(({ line, points }) => (
            <li
              key={line.name}
              className={css({ display: 'flex', gap: '8px', alignItems: 'center' })}
            >
              <span
                aria-hidden="true"
                style={{ backgroundColor: line.colour }}
                className={css({ flex: 'none', width: '14px', height: '4px', borderRadius: '2px' })}
              />
              <span className={css({ flex: '1 1 0', minWidth: 0, overflowWrap: 'anywhere' })}>
                {line.name}
                <span className={css({ color: theme.colors.contentSecondary })}>
                  {' '}
                  ({line.points.length} {line.points.length === 1 ? 'evaluation' : 'evaluations'})
                </span>
              </span>
              <span
                className={css({
                  fontVariantNumeric: 'tabular-nums',
                  color: points.length ? 'inherit' : theme.colors.contentSecondary,
                })}
              >
                {read(points)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <Numbers lines={lines} days={days} label={kpi.label} read={read} />
      {card.left_out.map((one) => (
        <Quiet key={`${one.version}|${one.name}`}>
          Not here: {one.name} of {one.version}, because {one.why}.
        </Quiet>
      ))}
      <TextLink to={card.to}>Open {card.opens}</TextLink>
    </Frame>
  );
}

/** The newest versions get the colours; with more than there are, the oldest are grey. */
function toLines(card: OverTimeCard, values: (number | null)[]): VersionLine[] {
  const versions = [...new Set(card.evaluations.map((one) => one.version))];
  const names = shortNames(versions);
  const grey = Math.max(0, versions.length - SERIES.length);
  return versions.map((version, i) => ({
    name: names[i],
    short: /(\d+)$/.exec(version) ? `v${/(\d+)$/.exec(version)![1]}` : version,
    colour: i < grey ? REFERENCE_LINE : SERIES[i - grey],
    points: card.evaluations.flatMap((one, index) => {
      const day = one.records_from ?? one.records_to;
      if (one.version !== version || !day) return [];
      const period = formatPeriod(day, one.records_to ?? day);
      return { id: one.id, day, period, value: values[index] };
    }),
  }));
}

type DrawingProps = {
  lines: VersionLine[];
  days: string[];
  at: number;
  unit: OverTimeCard['kpis'][number]['unit'];
  onPoint: (day: number) => void;
};

function Drawing({ lines, days, at, unit, onPoint }: DrawingProps) {
  const known = lines.flatMap(({ points }) => points.flatMap(({ value }) => value ?? []));
  const steps = known.length ? stepsOf(Math.min(...known), Math.max(...known)) : [0, 1];
  const [low, high] = [steps[0], steps[steps.length - 1]];
  const [first, last] = [Date.parse(days[0]), Date.parse(days[days.length - 1])];
  const x = (day: string) =>
    PLOT.left + 8 + ((Date.parse(day) - first) / (last - first)) * (PLOT.right - PLOT.left - 8);
  const y = (value: number) =>
    PLOT.bottom - ((value - low) / (high - low)) * (PLOT.bottom - PLOT.top);

  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const place = ((event.clientX - box.left) / box.width) * WIDTH;
    const far = days.map((day) => Math.abs(x(day) - place));
    onPoint(far.indexOf(Math.min(...far)));
  };
  const drawn = lines.map((line) => ({
    ...line,
    points: line.points.flatMap((p) => (p.value === null ? [] : { ...p, value: p.value })),
  }));
  const names = lines.length <= FEW ? namesAtTheEnd(drawn, x, y) : [];

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
      onPointerMove={point}
      onPointerDown={point}
      style={{ display: 'block', width: '100%' }}
    >
      {steps.map((value) => (
        <g key={value}>
          <line x1={PLOT.left} x2={PLOT.right} y1={y(value)} y2={y(value)} stroke={GRID} />
          <text
            x={PLOT.left - 6}
            y={y(value)}
            textAnchor="end"
            dominantBaseline="central"
            fontSize={12}
            fill={TEXT_MUTED}
          >
            {onAxis(value, steps[1] - steps[0], unit)}
          </text>
        </g>
      ))}
      <line
        x1={x(days[at])}
        x2={x(days[at])}
        y1={PLOT.top}
        y2={PLOT.bottom}
        stroke={REFERENCE_LINE}
      />
      {writtenDays(days).map(({ day, text }, i) => (
        <text
          key={day}
          x={x(day)}
          y={HEIGHT - 8}
          textAnchor={i === 0 ? 'start' : 'middle'}
          fontSize={12}
          fill={TEXT_MUTED}
        >
          {text}
        </text>
      ))}
      {drawn.map(({ name, colour, points }) => (
        <g key={name} data-version={name}>
          <polyline
            points={points.map((p) => `${x(p.day)},${y(p.value)}`).join(' ')}
            fill="none"
            stroke={colour}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          {points.map((p) => (
            <circle
              key={p.id}
              cx={x(p.day)}
              cy={y(p.value)}
              r={p.day === days[at] ? 5.5 : points.length > 40 ? 1.5 : 4}
              fill={colour}
              stroke="#fff"
              strokeWidth={points.length > 40 ? 0 : 1.5}
            />
          ))}
        </g>
      ))}
      {names.map((one) => (
        <text
          key={one.text}
          x={one.x + 9}
          y={one.y}
          dominantBaseline="central"
          fontSize={12.5}
          fontWeight={600}
          fill={TEXT}
          stroke="#fff"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {one.text}
        </text>
      ))}
    </svg>
  );
}

type Drawn = { short: string; points: { day: string; value: number }[] };

/** Where the name of each line goes: beside its last point, never one on top of another. */
function namesAtTheEnd(lines: Drawn[], x: (day: string) => number, y: (value: number) => number) {
  const placed: { text: string; x: number; y: number }[] = [];
  const ends = lines
    .flatMap(({ short, points }) => {
      const end = points[points.length - 1];
      return end ? { text: short, x: x(end.day), y: y(end.value) } : [];
    })
    .sort((a, b) => a.y - b.y);
  for (const one of ends) {
    const above = placed.filter((other) => Math.abs(other.x - one.x) < 30).pop();
    placed.push({ ...one, y: above ? Math.max(one.y, above.y + LINE) : one.y });
  }
  return placed;
}

/** Round numbers from below the lowest value to above the highest one. */
function stepsOf(lowest: number, highest: number): number[] {
  const span = highest - lowest || Math.abs(highest) || 1;
  const rough = span / 3;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * size).find((n) => n >= rough) ?? rough;
  const start = Math.floor(lowest / step);
  const end = Math.max(start + 1, Math.ceil(highest / step));
  return Array.from({ length: end - start + 1 }, (_, i) => (start + i) * step);
}

function onAxis(value: number, step: number, unit: DrawingProps['unit']): string {
  const isShare = unit === 'ratio' || unit === 'percent';
  const size = isShare ? step * 100 : step;
  const digits = Math.max(0, -Math.floor(Math.log10(size) + 1e-9));
  return `${(isShare ? value * 100 : value).toFixed(digits)}${isShare ? '%' : ''}`;
}

/** Up to five days: with the year where it is new, and the day of the month when it is needed. */
function writtenDays(days: string[]): { day: string; text: string }[] {
  const step = Math.ceil(days.length / MOST_DAYS);
  const some = days.filter((_, i) => i % step === 0);
  const months = some.map((day) => day.slice(0, 7));
  const isDaily = new Set(months).size < months.length;
  return some.map((day, i) => {
    const { day: number, month, year } = dayParts(day);
    const isNewYear = i === 0 || some[i - 1].slice(0, 4) !== year;
    return { day, text: `${isDaily ? `${number} ` : ''}${month}${isNewYear ? ` ${year}` : ''}` };
  });
}

/** The same values, to read them one by one or with a screen reader. */
function Numbers(props: {
  lines: VersionLine[];
  days: string[];
  label: string;
  read: (points: Point[]) => string;
}) {
  const [css, theme] = useStyletron();
  const { lines, days, label, read } = props;
  const cell = css({
    padding: '6px 8px',
    borderTop: `1px solid ${theme.colors.borderOpaque}`,
    textAlign: 'right',
    fontWeight: 400,
    whiteSpace: 'nowrap',
    ':first-child': { textAlign: 'left', paddingLeft: 0 },
  });
  const periodOf = (day: string) =>
    lines.flatMap(({ points }) => points).find((p) => p.day === day)!.period;
  return (
    <details>
      <summary className={css({ cursor: 'pointer', minHeight: '28px' })}>All the numbers</summary>
      <div className={css({ maxHeight: '420px', overflow: 'auto' })}>
        <table
          aria-label={`${label} of each evaluation`}
          className={css({
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '14px',
            fontVariantNumeric: 'tabular-nums',
          })}
        >
          <thead>
            <tr>
              <th scope="col" className={cell}>
                Records
              </th>
              {lines.map((line) => (
                <th key={line.name} scope="col" className={cell}>
                  {line.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day}>
                <th scope="row" className={cell}>
                  {periodOf(day)}
                </th>
                {lines.map((line) => {
                  const points = line.points.filter((p) => p.day === day);
                  return (
                    <td key={line.name} className={cell}>
                      {points.length ? read(points) : ''}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

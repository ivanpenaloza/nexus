import { useStyletron } from 'baseui';

import { share } from '../scale';

import type { Step } from '../places';
import type { Axis } from '../scale';

const HEIGHT = 138;
const TOP = 14;
const BOTTOM = HEIGHT - 24; // leaves room for a number under the lowest dot

export type TrendLine = {
  name: string;
  color: string;
  isDashed?: boolean;
  /** Marked with dots and with its first and last value written out. */
  isMain?: boolean;
  values: (number | null)[];
};

/** The chosen state month by month, on the same scale for every state. */
export function StateTrend(props: {
  title: string;
  steps: Step[];
  index: number;
  axis: Axis;
  lines: TrendLine[];
  format: (value: number) => string;
}) {
  const [css, theme] = useStyletron();
  const { steps, index, axis, lines, format } = props;
  const count = steps.length;
  const every = Math.ceil(count / 8);
  const x = (i: number) => ((i + 0.5) / count) * 100;
  const y = (value: number) => BOTTOM - (share(axis, value) / 100) * (BOTTOM - TOP);
  const summary = lines
    .map((line) => {
      const known = line.values.filter((v) => v !== null);
      return known.length
        ? `${line.name}: ${format(known[0])} at first, ${format(known[known.length - 1])} at the end`
        : `${line.name}: no values`;
    })
    .join('. ');

  return (
    <figure className={css({ flex: '1.7 1 300px', minWidth: 0, margin: 0 })}>
      <figcaption
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          gap: '2px 14px',
          marginBottom: '6px',
          fontSize: '13px',
          lineHeight: '18px',
          color: '#3D5C65',
        })}
      >
        <strong className={css({ color: theme.colors.contentPrimary })}>{props.title}</strong>
        {lines.map((line) => (
          <span
            key={line.name}
            className={css({ display: 'inline-flex', alignItems: 'center', gap: '6px' })}
          >
            <svg aria-hidden width="18" height="10">
              <line
                x1="1"
                x2="17"
                y1="5"
                y2="5"
                stroke={line.color}
                strokeWidth="2.5"
                strokeDasharray={line.isDashed ? '5 4' : undefined}
              />
            </svg>
            {line.name}
          </span>
        ))}
      </figcaption>
      <div className={css({ paddingLeft: '48px' })}>
        <svg
          role="img"
          aria-label={`${props.title}. ${summary}.`}
          width="100%"
          height={HEIGHT + 24}
          overflow="visible"
          display="block"
          fontSize="13"
        >
          <rect
            x={`${x(index) - Math.min(7, 50 / count)}%`}
            y="0"
            width={`${2 * Math.min(7, 50 / count)}%`}
            height={HEIGHT}
            rx="6"
            fill="#E6F0FA"
          />
          {axis.ticks.map((tick) => (
            <g key={tick.at}>
              <line x1="0" x2="100%" y1={y(tick.at)} y2={y(tick.at)} stroke="#E3ECEE" />
              <text x="-8" y={y(tick.at) + 4} textAnchor="end" fill="#3D5C65">
                {tick.label}
              </text>
            </g>
          ))}
          {lines.map((line) =>
            line.values.map((value, i) => {
              const before = line.values[i - 1];
              if (value === null || before === null || before === undefined) return null;
              return (
                <line
                  key={`${line.name}-${steps[i].key}`}
                  x1={`${x(i - 1)}%`}
                  x2={`${x(i)}%`}
                  y1={y(before)}
                  y2={y(value)}
                  stroke={line.color}
                  strokeWidth={line.isMain ? 2.5 : line.isDashed ? 1.5 : 2}
                  strokeDasharray={line.isDashed ? '5 4' : undefined}
                  strokeLinecap="round"
                />
              );
            })
          )}
          {lines
            .filter((line) => line.isMain)
            .flatMap((line) =>
              line.values.map((value, i) => {
                if (value === null) return null;
                const isNow = i === index;
                const isEnd = i === 0 || i === count - 1;
                // The number goes to the side away from the whole country's line.
                const country = lines.find((l) => l.isDashed)?.values[i] ?? value;
                const offset = value > country ? -12 : 21;
                return (
                  <g key={steps[i].key}>
                    <title>{`${steps[i].label}: ${format(value)}`}</title>
                    <circle
                      cx={`${x(i)}%`}
                      cy={y(value)}
                      r={isNow ? 6 : 4}
                      fill={isNow ? line.color : '#ffffff'}
                      stroke={line.color}
                      strokeWidth="2"
                    />
                    {(isNow || isEnd) && (
                      <text
                        x={`${x(i)}%`}
                        y={y(value) + offset}
                        textAnchor="middle"
                        fontWeight="700"
                        fill="#0B2A33"
                        stroke="#ffffff"
                        strokeWidth="4"
                        paintOrder="stroke"
                      >
                        {format(value)}
                      </text>
                    )}
                  </g>
                );
              })
            )}
          {steps.map((step, i) =>
            (count - 1 - i) % every === 0 ? (
              <text
                key={step.key}
                x={`${x(i)}%`}
                y={HEIGHT + 19}
                textAnchor="middle"
                fontWeight={i === index ? 700 : 500}
                fill={i === index ? '#0B2A33' : '#3D5C65'}
              >
                {step.tick.length > 14 ? `${step.tick.slice(0, 13)}…` : step.tick}
              </text>
            ) : null
          )}
        </svg>
      </div>
    </figure>
  );
}

import { useStyletron } from 'baseui';

import { formatKpi } from '../components/format';
import { Panel } from '../components/layout';
import { GRID, TEXT, TEXT_MUTED } from '../theme/chart-colors';
import { kpiValue, qualityKpis } from './runs';

import type { ChartProps } from './chart-panel';

const WIDTH = 1240;
const SIDE = 60;
const TOP = 58;
const BOTTOM = 270;

/** Parallel coordinates: a vertical axis for each KPI and a line for each run. */
export function ParallelKpis(props: ChartProps) {
  const { runs, highlight, onHighlight } = props;
  const [css] = useStyletron();
  const axes = qualityKpis(runs).flatMap((kpi) => {
    const values = runs.flatMap((run) => kpiValue(run, kpi.name) ?? []);
    if (!values.length) return [];
    const [low, high] = [Math.min(...values), Math.max(...values)];
    return {
      kpi,
      worst: kpi.higher_is_better ? low : high,
      best: kpi.higher_is_better ? high : low,
    };
  });
  const x = (index: number) => SIDE + (index * (WIDTH - 2 * SIDE)) / Math.max(1, axes.length - 1);
  const y = ({ worst, best }: (typeof axes)[number], value: number) =>
    best === worst
      ? (TOP + BOTTOM) / 2
      : BOTTOM - ((value - worst) / (best - worst)) * (BOTTOM - TOP);

  return (
    <Panel>
      <div className={css({ overflowX: 'auto' })}>
        <svg
          viewBox={`0 0 ${WIDTH} 300`}
          role="img"
          aria-label="All the KPIs of each evaluation, one line each. The table below has the values."
          className={css({ display: 'block', width: '100%', minWidth: '900px' })}
        >
          {axes.map((axis, index) => (
            <g key={axis.kpi.name} textAnchor="middle" fontSize="12" fill={TEXT_MUTED}>
              <text x={x(index)} y={index % 2 ? 32 : 14} fill={TEXT} fontWeight="600">
                {axis.kpi.label}
              </text>
              <text x={x(index)} y={TOP - 8}>
                {formatKpi(axis.best, axis.kpi.unit)}
              </text>
              <line
                x1={x(index)}
                x2={x(index)}
                y1={TOP}
                y2={BOTTOM}
                stroke={GRID}
                strokeWidth="2"
              />
              <text x={x(index)} y={BOTTOM + 20}>
                {formatKpi(axis.worst, axis.kpi.unit)}
              </text>
            </g>
          ))}
          {runs.map((run) => {
            const points = axes.flatMap((axis, index) => {
              const value = kpiValue(run, axis.kpi.name);
              return value === null ? [] : { axis, value, x: x(index), y: y(axis, value) };
            });
            const path = points.map((p) => `${p.x},${p.y}`).join(' ');
            const isOn = highlight === run.id;
            return (
              <g
                key={run.id}
                opacity={highlight === undefined || isOn ? 1 : 0.15}
                onPointerEnter={() => onHighlight(run.id)}
                onPointerLeave={() => onHighlight(undefined)}
              >
                <polyline points={path} fill="none" stroke="transparent" strokeWidth="14" />
                <polyline
                  points={path}
                  fill="none"
                  stroke={run.color}
                  strokeWidth={isOn ? 4 : 2.5}
                />
                {points.map((p) => (
                  <circle
                    key={p.axis.kpi.name}
                    cx={p.x}
                    cy={p.y}
                    r="5"
                    fill={run.color}
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  >
                    <title>{`${run.label}, ${p.axis.kpi.label}: ${formatKpi(p.value, p.axis.kpi.unit)}`}</title>
                  </circle>
                ))}
              </g>
            );
          })}
        </svg>
      </div>
    </Panel>
  );
}

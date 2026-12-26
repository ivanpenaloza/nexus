import { useState } from 'react';
import { useStyletron } from 'baseui';

import { formatKpi } from '../components/format';
import { Panel } from '../components/layout';
import { Switch } from '../tools/maps/map-filters';
import { allKpis, bestRuns, formatDifference, kpiValue } from './runs';

import type { ReportKpi } from '../api/types';
import type { ChartProps } from './chart-panel';

const CHOICES = [
  { id: 'values', label: 'Values' },
  { id: 'differences', label: 'Differences' },
];

/** One small bar chart for each KPI, with a bar for each run. */
export function KpiBars(props: ChartProps) {
  const [css, theme] = useStyletron();
  const [show, setShow] = useState('values');
  return (
    <>
      <div className={css({ display: 'flex', marginBottom: theme.sizing.scale600 })}>
        <Switch id="bars-show" label="Bars show" options={CHOICES} value={show} onPick={setShow} />
      </div>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))',
          gap: theme.sizing.scale500,
        })}
      >
        {allKpis(props.runs).map((kpi) => (
          <Panel key={kpi.name}>
            <h3
              title={kpi.description}
              className={css({ ...theme.typography.LabelMedium, margin: 0 })}
            >
              {kpi.label}
              {!kpi.higher_is_better && (
                <span className={css({ color: theme.colors.contentSecondary, fontWeight: 400 })}>
                  {' '}
                  (lower is better)
                </span>
              )}
            </h3>
            <Bars {...props} kpi={kpi} show={show} />
          </Panel>
        ))}
      </div>
    </>
  );
}

function Bars(props: ChartProps & { kpi: ReportKpi; show: string }) {
  const { kpi, runs, baseline, show, highlight, onHighlight } = props;
  const [css, theme] = useStyletron();
  const best = bestRuns(kpi, runs);
  const reference = kpiValue(baseline, kpi.name);
  const rows = runs.map((run) => {
    const value = kpiValue(run, kpi.name);
    const difference = value === null || reference === null ? null : value - reference;
    return { run, value, difference, drawn: show === 'values' ? value : difference };
  });
  // Bars always start at zero, which sits inside the track when some values are negative.
  const low = Math.min(0, ...rows.map((r) => r.drawn ?? 0));
  const high = Math.max(0, ...rows.map((r) => r.drawn ?? 0));
  const span = high - low || 1;

  return (
    <ul className={css({ listStyle: 'none', padding: 0, margin: `${theme.sizing.scale400} 0 0` })}>
      {rows.map(({ run, value, difference, drawn }) => (
        <li
          key={run.id}
          onPointerEnter={() => onHighlight(run.id)}
          onPointerLeave={() => onHighlight(undefined)}
          className={css({
            padding: `${theme.sizing.scale200} 0`,
            opacity: highlight === undefined || highlight === run.id ? 1 : 0.35,
            transition: 'opacity 120ms',
          })}
        >
          <div
            className={css({
              ...theme.typography.ParagraphSmall,
              display: 'flex',
              justifyContent: 'space-between',
              gap: theme.sizing.scale400,
              fontVariantNumeric: 'tabular-nums',
            })}
          >
            <span>{run.label}</span>
            <span className={css({ whiteSpace: 'nowrap' })}>
              {run.id !== baseline.id && difference !== null && (
                <span className={css({ color: theme.colors.contentSecondary })}>
                  {formatDifference(difference, kpi.unit)}{' '}
                </span>
              )}
              <strong>{formatKpi(value, kpi.unit)}</strong>
              {best.includes(run) && <span title="Best value"> ★</span>}
            </span>
          </div>
          <div
            className={css({
              position: 'relative',
              height: '10px',
              borderRadius: '3px',
              backgroundColor: theme.colors.backgroundSecondary,
            })}
          >
            <div
              className={css({ position: 'absolute', top: 0, bottom: 0, borderRadius: '3px' })}
              style={{
                left: `${((Math.min(0, drawn ?? 0) - low) / span) * 100}%`,
                width: `${(Math.abs(drawn ?? 0) / span) * 100}%`,
                backgroundColor: run.color,
              }}
            />
            {low < 0 && (
              <div
                className={css({
                  position: 'absolute',
                  top: '-2px',
                  bottom: '-2px',
                  width: '1px',
                  backgroundColor: theme.colors.contentSecondary,
                })}
                style={{ left: `${(-low / span) * 100}%` }}
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

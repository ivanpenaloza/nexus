import { useStyletron } from 'baseui';

import { useMargins } from '../api/hooks';
import { Loading, Problem } from '../components/layout';
import { ChartGrid, ChartPanel, NothingToDraw } from './chart-panel';
import { allKpis, canBeBetter, formatDifference, kpiValue } from './runs';

import type { Margins, ReportKpi } from '../api/types';
import type { ChartProps } from './chart-panel';
import type { Run } from './runs';

// Not the colours of the evaluations: here a colour says better or worse.
const VERDICTS = {
  better: { text: 'Very likely better', color: '#00707F' },
  worse: { text: 'Very likely worse', color: '#b80023' },
  luck: { text: 'Could be luck', color: '#8a9ba1' },
};

/** For each KPI, whether the difference with the baseline is more than the luck of the draw. */
export function RealOrLuck({ projectKey, runs, baseline }: ChartProps) {
  const others = runs.filter((run) => run.id !== baseline.id);
  const margins = useMargins(
    projectKey,
    others.map((run) => run.id),
    baseline.id
  );
  if (!others.length) {
    return <NothingToDraw>Show another evaluation besides {baseline.label}.</NothingToDraw>;
  }
  return (
    <ChartGrid narrowest={520}>
      {others.map((run, i) => {
        const { data, error } = margins[i];
        return (
          <ChartPanel
            key={run.id}
            title={`${run.label} against ${baseline.label}`}
            about={data ? explain(data) : undefined}
          >
            {data ? (
              <Differences run={run} baseline={baseline} margins={data} />
            ) : error ? (
              <Problem error={error} />
            ) : (
              <Loading />
            )}
          </ChartPanel>
        );
      })}
    </ChartGrid>
  );
}

function explain({ same_records, confidence, rounds }: Margins): string {
  const records = same_records
    ? 'Both were measured on the same records.'
    : 'They were measured on different records, so the bars are wider.';
  return `The bar is where the difference would be ${confidence} times in 100, with other records like these (${rounds} draws). A bar that touches the middle line, which is no difference, could be luck. Each row has its own scale. ${records}`;
}

function Differences(props: { run: Run; baseline: Run; margins: Margins }) {
  const { run, baseline, margins } = props;
  const [css, theme] = useStyletron();
  const rows = allKpis([run, baseline])
    .filter(canBeBetter)
    .flatMap((kpi) => {
      const [value, reference] = [kpiValue(run, kpi.name), kpiValue(baseline, kpi.name)];
      const range = margins.ranges[kpi.name];
      if (value === null || reference === null || !range) return [];
      return { kpi, difference: value - reference, range };
    });
  return (
    <ul className={css({ listStyle: 'none', margin: 0, padding: 0 })}>
      {rows.map(({ kpi, difference, range: [low, high] }) => {
        const { text, color } = VERDICTS[verdict(kpi, low, high)];
        // KPIs have different units, so each row has its own scale around zero.
        const most = Math.max(Math.abs(low), Math.abs(high), Math.abs(difference)) || 1;
        const at = (value: number) => 50 + (value / most) * 48;
        return (
          <li
            key={kpi.name}
            className={css({
              ...theme.typography.ParagraphSmall,
              padding: `${theme.sizing.scale300} 0`,
              borderTop: `1px solid ${theme.colors.borderOpaque}`,
              ':first-child': { borderTopWidth: 0 },
            })}
          >
            <div
              className={css({
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                gap: `0 ${theme.sizing.scale500}`,
                fontVariantNumeric: 'tabular-nums',
              })}
            >
              <span>
                {kpi.label}
                {!kpi.higher_is_better && ' (lower is better)'}
              </span>
              <span>
                <span className={css({ color: theme.colors.contentSecondary })}>
                  {formatDifference(difference, kpi.unit)}, from {formatDifference(low, kpi.unit)}{' '}
                  to {formatDifference(high, kpi.unit)}{' '}
                </span>
                <strong>{text}</strong>
              </span>
            </div>
            <div aria-hidden="true" className={css({ position: 'relative', height: '20px' })}>
              <div
                className={css({
                  position: 'absolute',
                  left: '50%',
                  top: 0,
                  bottom: 0,
                  width: '2px',
                  marginLeft: '-1px',
                  backgroundColor: theme.colors.contentSecondary,
                })}
              />
              <div
                className={css({
                  position: 'absolute',
                  top: '6px',
                  height: '8px',
                  borderRadius: '4px',
                  opacity: 0.45,
                })}
                style={{ left: `${at(low)}%`, width: `${at(high) - at(low)}%`, background: color }}
              />
              <div
                className={css({
                  position: 'absolute',
                  top: '3px',
                  width: '10px',
                  height: '10px',
                  marginLeft: '-7px',
                  borderRadius: '50%',
                  border: '2px solid #fff',
                })}
                style={{ left: `${at(difference)}%`, background: color }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function verdict(kpi: ReportKpi, low: number, high: number): keyof typeof VERDICTS {
  // Judged by the numbers as they are shown, so that "from 0.0 pts" is never called real.
  const shown = (end: number) => parseFloat(formatDifference(end, kpi.unit).replace('−', '-'));
  if (shown(low) <= 0 && shown(high) >= 0) return 'luck';
  return low > 0 === kpi.higher_is_better ? 'better' : 'worse';
}

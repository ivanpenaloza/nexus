import { useMemo } from 'react';
import { useStyletron } from 'baseui';

import { Plot } from '../../charts/plot';
import { formatCount, formatKpi } from '../../components/format';
import { TextLink } from '../../components/text-link';
import { INK, LINE } from '../../pipelines/parts';
import { SERIES } from '../../theme/chart-colors';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { Box, LIMIT_COLOR, Note } from './bits';
import { mainKpis, monthWords, recordsWords } from './words';

import type { Data } from 'plotly.js-dist-min';
import type { Production, ProductionVersion } from '../types';

/** How good a version is on the newest test data. */
export function Results({ project, version }: { project: string; version: ProductionVersion }) {
  const [css] = useStyletron();
  const { evaluation } = version;
  if (!evaluation) {
    return (
      <Box title={`How good version ${version.version} is`}>
        <Note>
          Nobody has measured it on test data yet.{' '}
          <TextLink to={`/p/${project}/evaluations/new`}>New evaluation</TextLink>
        </Note>
      </Box>
    );
  }
  return (
    <section aria-label={`Results of version ${version.version}`}>
      <dl
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: '12px',
          margin: '0 0 8px',
        })}
      >
        {mainKpis(version).map((kpi) => (
          <div
            key={kpi.name}
            className={css({
              padding: '12px 16px',
              border: `1px solid ${LINE}`,
              borderRadius: '16px',
              backgroundColor: '#FFFFFF',
            })}
          >
            <dt className={css({ fontSize: '14px', color: INK.soft })}>{kpi.label}, test data</dt>
            <dd
              className={css({
                margin: 0,
                fontSize: '24px',
                lineHeight: '32px',
                fontWeight: 700,
                color: NEXUS_PALETTE.teal800,
                fontVariantNumeric: 'tabular-nums',
              })}
            >
              {formatKpi(kpi.value, kpi.unit)}
            </dd>
            {kpi.limit && (
              <dd
                className={css({
                  margin: 0,
                  fontSize: '13px',
                  color: kpi.passed === false ? '#8A0031' : INK.soft,
                })}
              >
                {kpi.passed === false ? 'Outside its limit: ' : 'Limit: '}
                {kpi.limit}
              </dd>
            )}
          </div>
        ))}
      </dl>
      <Note>
        From{' '}
        <TextLink to={`/p/${project}/evaluations/${evaluation.id}`}>{evaluation.name}</TextLink>,
        with {formatCount(evaluation.rows)} records.
      </Note>
    </section>
  );
}

/** The AUC of each version in each month, with the least that is accepted. */
export function Months({ project, production }: { project: string; production: Production }) {
  const { live, auc_limit: limit } = production;
  // One colour for each version, never used twice: the newest ones stay.
  const measured = useMemo(
    () =>
      production.months
        .filter(({ points }) => points.length)
        .sort((a, b) => a.version - b.version)
        .slice(-SERIES.length),
    [production.months]
  );
  const months = useMemo(
    () => [...new Set(measured.flatMap(({ points }) => points.map(({ month }) => month)))].sort(),
    [measured]
  );
  // In one year only, its number goes once, under the months.
  const years = new Set(months.map((month) => month.slice(0, 4)));
  const year = years.size === 1 ? [...years][0] : undefined;
  const data = useMemo<Data[]>(() => {
    const x = months.map((month) => monthWords(month).slice(0, year ? 3 : undefined));
    const lines = measured.map<Data>(({ version, points }, index) => ({
      type: 'scatter',
      mode: 'lines+markers',
      name: `Version ${version}`,
      x,
      y: months.map((month) => points.find((point) => point.month === month)?.auc ?? null),
      line: { color: SERIES[index], width: version === live ? 3 : 2 },
      marker: { color: SERIES[index], size: 8 },
    }));
    if (limit === null) return lines;
    const line = { color: LIMIT_COLOR, width: 2, dash: 'dash' } as const;
    return [
      ...lines,
      { type: 'scatter', mode: 'lines', name: 'Limit', x, y: x.map(() => limit), line },
    ];
  }, [measured, months, year, live, limit]);

  if (!measured.length) {
    return (
      <Box title="AUC of each month, test data">
        <Note>
          No evaluation says from which month its records are.{' '}
          <TextLink to={`/p/${project}/evaluations/new`}>New evaluation</TextLink>
        </Note>
      </Box>
    );
  }
  const names = measured.map(({ version }) => version).join(', ');
  return (
    <Box title="AUC of each month, test data">
      <Plot
        label={`AUC of each month, versions ${names}`}
        data={data}
        xTitle={year ? `Records of ${year}` : 'Month of the records'}
        yTitle="AUC"
        hasLegend
        hover="x unified"
        isCategories
        yFormat=".1%"
      />
      <Note>{recordsWords(measured.flatMap(({ points }) => points))}</Note>
    </Box>
  );
}

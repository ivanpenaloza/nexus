import { dayParts, formatCount, formatKpi } from '../../components/format';

import type { MeasuredKpi, ProductionVersion, ScoredMonth } from '../types';

/** "Aug 2026", from "2026-08" or from any day of that month. */
export function monthWords(month: string): string {
  const { month: name, year } = dayParts(`${month.slice(0, 7)}-01`);
  return `${name} ${year}`;
}

/** The KPIs worth a place beside a version: AUC and KS when it has them, else its first two. */
export function mainKpis(version: ProductionVersion): MeasuredKpi[] {
  const kpis = version.evaluation?.kpis ?? [];
  const known = ['auc', 'ks'].flatMap((name) => kpis.filter((kpi) => kpi.name === name));
  return known.length ? known : kpis.slice(0, 2);
}

/** "AUC 80.3%, KS 45.4%" */
export const kpisInLine = (version: ProductionVersion) =>
  mainKpis(version)
    .map((kpi) => `${kpi.label} ${formatKpi(kpi.value, kpi.unit)}`)
    .join(', ');

/** "24,000 records in each month." */
export function recordsWords(points: ScoredMonth[]): string {
  const rows = points.map((point) => point.rows);
  const [least, most] = [Math.min(...rows), Math.max(...rows)];
  const said =
    least === most ? formatCount(least) : `${formatCount(least)} to ${formatCount(most)}`;
  return `${said} records in each month.`;
}

/** Whether using this version would be a return to an earlier one. */
export const isBack = (version: ProductionVersion) => version.stage === 'retired';

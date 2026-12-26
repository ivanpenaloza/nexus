import { SERIES } from '../theme/chart-colors';

import type { EvaluationDetail, Report, ReportKpi, Unit } from '../api/types';

/** One evaluation being compared: its name and colour are the same in every chart. */
export type Run = {
  id: number;
  label: string;
  color: string;
  report: Report;
  evaluation: EvaluationDetail;
};

/** One colour each: more than this could not be told apart. */
export const MAX_RUNS = SERIES.length;

export function toRuns(evaluations: EvaluationDetail[]): Run[] {
  const names = evaluations.map((e) => `${e.name}${e.version ? ` (v${e.version})` : ''}`);
  return evaluations.flatMap((evaluation, index) => {
    if (!evaluation.report) return [];
    const isRepeated = names.filter((name) => name === names[index]).length > 1;
    return {
      id: evaluation.id,
      label: isRepeated ? `${names[index]} #${evaluation.id}` : names[index],
      color: SERIES[index],
      report: evaluation.report,
      evaluation,
    };
  });
}

/** Every KPI that at least one run has, in the order of the reports. */
export function allKpis(runs: Run[]): ReportKpi[] {
  const byName = new Map<string, ReportKpi>();
  for (const run of runs) {
    for (const kpi of run.report.kpis) if (!byName.has(kpi.name)) byName.set(kpi.name, kpi);
  }
  return [...byName.values()];
}

export function kpiValue(run: Run, kpi: string): number | null {
  return run.report.kpis.find((k) => k.name === kpi)?.value ?? null;
}

// These describe the records, not the model: no value is better than another.
const DESCRIPTIVE = new Set(['event_rate']);

export function canBeBetter(kpi: { name: string }): boolean {
  return !DESCRIPTIVE.has(kpi.name);
}

/** The KPIs that say how good the runs are. */
export function qualityKpis(runs: Run[]): ReportKpi[] {
  return allKpis(runs).filter(canBeBetter);
}

/** The runs with the best value of a KPI; none when all are equal or nothing can be compared. */
export function bestRuns(kpi: ReportKpi, runs: Run[]): Run[] {
  if (!canBeBetter(kpi)) return [];
  const known = runs.flatMap((run) => kpiValue(run, kpi.name) ?? []);
  if (known.length < 2 || new Set(known).size === 1) return [];
  const target = kpi.higher_is_better ? Math.max(...known) : Math.min(...known);
  return runs.filter((run) => kpiValue(run, kpi.name) === target);
}

/** A difference with its sign. Ratios are read as percentages, so theirs are in points. */
export function formatDifference(difference: number, unit: Unit): string {
  const isShare = unit === 'ratio' || unit === 'percent';
  const size = Math.abs(isShare ? difference * 100 : difference);
  const digits = isShare ? 1 : size >= 10 ? 1 : 3;
  const text = size.toLocaleString('en-US', {
    minimumFractionDigits: isShare ? 1 : 0,
    maximumFractionDigits: digits,
  });
  if (Number(size.toFixed(digits)) === 0) return isShare ? '0.0 pts' : '0';
  return `${difference > 0 ? '+' : '−'}${text}${isShare ? ' pts' : ''}`;
}

/** Whether the runs were measured on different records, which also moves their KPIs. */
export function haveDifferentRecords(runs: Run[]): boolean {
  const records = runs.map(({ evaluation: e }) => `${e.filename}|${e.data_from}|${e.data_to}`);
  return new Set(records).size > 1;
}

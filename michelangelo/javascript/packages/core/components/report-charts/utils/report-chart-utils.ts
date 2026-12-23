import { LATITUDE_AXIS, LONGITUDE_AXIS } from '../constants';

import type { ReportCellValue, ReportChart } from '../types';

/** Whether a point chart holds geographic coordinates and belongs on a map. */
export function isMapChart(chart: ReportChart): boolean {
  return (
    chart.pointChart?.xAxis?.toLowerCase() === LONGITUDE_AXIS &&
    chart.pointChart?.yAxis?.toLowerCase() === LATITUDE_AXIS
  );
}

/** Whether a cell holds text. The API sends `number: 0` alongside the text of a text cell. */
export function isTextCell(value: ReportCellValue | undefined): boolean {
  return (value?.strValue ?? '') !== '' || value?.number === undefined;
}

export function formatCell(value: ReportCellValue | undefined): string {
  if (isTextCell(value)) return value?.strValue ?? '';
  return formatNumber(value?.number ?? 0);
}

export function formatNumber(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString();
  return Math.abs(value) >= 100 ? value.toFixed(1) : value.toFixed(3);
}

/** Turns a metric key such as `top_decile_lift` into a column heading. */
export function formatColumnName(name: string): string {
  const acronyms = new Set(['auc', 'ks', 'f1']);
  const words = name.split('_').map((word) => (acronyms.has(word) ? word.toUpperCase() : word));
  const label = words.join(' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

import { DEFAULT_THRESHOLD, FILTER_TYPE } from '../constants';

import type {
  ReportCellValue,
  ReportChart,
  ReportDataset,
  ReportFilterSelection,
  ReportMatrix,
} from '../types';

/** The selection a report opens with: each segment filter's own default, thresholds at 0.5. */
export function getInitialSelection(charts: ReportChart[]): ReportFilterSelection {
  const selection: ReportFilterSelection = { segments: {}, thresholds: {} };
  for (const { filter } of charts) {
    if (!filter?.filterId) continue;
    if (filter.filterType === FILTER_TYPE.THRESHOLD) {
      selection.thresholds[filter.filterId] = closestTo(
        filter.filterValues ?? [],
        DEFAULT_THRESHOLD
      );
    } else {
      const all = filter.segmentValues ?? [];
      const chosen = filter.selectedSegmentValues ?? [];
      selection.segments[filter.filterId] = chosen.length > 0 ? chosen : all.slice(0, 1);
    }
  }
  return selection;
}

export function closestTo(values: number[], target: number): number {
  return values.reduce(
    (best, value) => (Math.abs(value - target) < Math.abs(best - target) ? value : best),
    values[0] ?? target
  );
}

/** Segment values the chart's own filters currently allow, or null when it has no segment filter. */
function allowedSegments(chart: ReportChart, selection: ReportFilterSelection): string[] | null {
  const ids = (chart.filterGroup ?? []).filter((id) => id in selection.segments);
  return ids.length > 0 ? ids.flatMap((id) => selection.segments[id]) : null;
}

function matchesSegments(values: ReportCellValue[] | undefined, allowed: string[] | null) {
  const tagged = (values ?? []).flatMap((value) => (value.strValue ? [value.strValue] : []));
  return allowed === null || tagged.length === 0 || tagged.every((tag) => allowed.includes(tag));
}

/** Lines, bars or point sets left after the report's segment filters are applied. */
export function filterDatasets(
  datasets: ReportDataset[] | undefined,
  chart: ReportChart,
  selection: ReportFilterSelection
): ReportDataset[] {
  const allowed = allowedSegments(chart, selection);
  return (datasets ?? []).filter((dataset) => matchesSegments(dataset.filterValue, allowed));
}

/** Confusion matrices for the selected threshold, one per selected segment. */
export function filterMatrices(
  chart: ReportChart,
  selection: ReportFilterSelection
): ReportMatrix[] {
  const allowed = allowedSegments(chart, selection);
  const thresholdId = (chart.filterGroup ?? []).find((id) => id in selection.thresholds);
  const threshold = thresholdId === undefined ? undefined : selection.thresholds[thresholdId];
  const matrices = (chart.confusionMatrix?.matrixSeries ?? []).flatMap((s) => s.matrices ?? []);
  return matrices.filter((matrix) => {
    const numbers = (matrix.filterValues ?? []).flatMap((v) =>
      v.number === undefined ? [] : [v.number]
    );
    const atThreshold =
      threshold === undefined || numbers.length === 0 || numbers.includes(threshold);
    return atThreshold && matchesSegments(matrix.filterValues, allowed);
  });
}

/** The segment a matrix belongs to, if it is tagged with one. */
export function getMatrixSegment(matrix: ReportMatrix): string | undefined {
  return matrix.filterValues?.find((value) => value.strValue)?.strValue;
}

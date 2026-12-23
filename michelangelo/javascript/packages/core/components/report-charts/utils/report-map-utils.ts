import { formatColumnName } from './report-chart-utils';

import type { ReportDataPoint } from '../types';

/**
 * The popup of one record: its identifier, its group, then each detail on its own row.
 * Built from DOM nodes with `textContent`, so values from the data are never read as HTML.
 */
export function buildMapPopup(groupName: string, point: ReportDataPoint): HTMLElement {
  const popup = document.createElement('div');

  const heading = document.createElement('strong');
  // An empty label means the record has no identifier.
  const label = point.pointLabel ?? '';
  heading.textContent = label === '' ? groupName : label;
  popup.append(heading);

  const details = document.createElement('dl');
  details.style.cssText =
    'display:grid;grid-template-columns:auto auto;gap:2px 12px;margin:6px 0 0';
  for (const [name, value] of Object.entries(point.pointMetadata ?? {})) {
    const term = document.createElement('dt');
    term.textContent = formatColumnName(name);
    const description = document.createElement('dd');
    description.textContent = value;
    description.style.cssText = 'margin:0;text-align:right;font-weight:600';
    details.append(term, description);
  }
  popup.append(details);
  return popup;
}

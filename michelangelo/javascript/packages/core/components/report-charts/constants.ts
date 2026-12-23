export const CHART_TYPE = {
  TABLE: 'CHART_TYPE_TABLE',
  LINE: 'CHART_TYPE_LINE_CHART',
  BAR: 'CHART_TYPE_BAR_CHART',
  POINT: 'CHART_TYPE_POINT_CHART',
  CONFUSION_MATRIX: 'CHART_TYPE_CONFUSION_MATRIX',
  FILTER: 'CHART_TYPE_FILTER',
  RICH_TEXT: 'CHART_TYPE_RICH_TEXT',
  IMAGE: 'CHART_TYPE_IMAGE',
  SCALAR: 'CHART_TYPE_SCALAR',
} as const;

export const FILTER_TYPE = {
  SEGMENT: 'FILTER_TYPE_SEGMENT',
  MULTI_SEGMENT: 'FILTER_TYPE_MULTI_SEGMENT',
  THRESHOLD: 'FILTER_TYPE_THRESHOLD',
} as const;

/** A point chart with these axis names is drawn on a map instead of a scatter plot. */
export const LONGITUDE_AXIS = 'longitude';
export const LATITUDE_AXIS = 'latitude';

export const CHART_HEIGHT = '360px';
export const MAP_HEIGHT = '520px';

/** Threshold a report opens on when the reader has not moved the slider. */
export const DEFAULT_THRESHOLD = 0.5;

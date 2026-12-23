/**
 * The parts of an evaluation report's charts that Studio draws. These mirror the JSON form of
 * `michelangelo.api.v2.Chart`, keeping only the fields the renderers read.
 */
export type ReportCellValue = { strValue?: string; number?: number };

export type ReportDataPoint = {
  x?: number;
  y?: number;
  pointLabel?: string;
  pointMetadata?: Record<string, string>;
};

export type ReportDataset = {
  lineName?: string;
  points?: ReportDataPoint[];
  filterValue?: ReportCellValue[];
};

export type ReportSeriesChart = { xAxis?: string; yAxis?: string };

export type ReportMatrix = {
  name?: string;
  matrixRows?: { cells?: ReportCellValue[] }[];
  filterValues?: ReportCellValue[];
};

export type ReportFilter = {
  filterId?: string;
  filterType?: string;
  segmentValues?: string[];
  selectedSegmentValues?: string[];
  filterValues?: number[];
};

export type ReportChart = {
  chartType?: string;
  title?: string;
  sectionId?: string;
  description?: string;
  filterGroup?: string[];
  chartLayoutSpec?: { isInline?: boolean; width?: string };
  table?: { columnNames?: string[]; rows?: { values?: ReportCellValue[] }[] };
  lineChart?: ReportSeriesChart & { lines?: ReportDataset[] };
  barChart?: ReportSeriesChart & { bars?: ReportDataset[] };
  pointChart?: ReportSeriesChart & { pointSets?: ReportDataset[] };
  confusionMatrix?: { matrixSeries?: { matrices?: ReportMatrix[] }[] };
  filter?: ReportFilter;
  richText?: { text?: string };
  image?: { src?: string; description?: string };
  scalar?: { scalarName?: string; cellValue?: ReportCellValue };
};

/** What the reader has chosen in the report's filters, keyed by filter id. */
export type ReportFilterSelection = {
  segments: Record<string, string[]>;
  thresholds: Record<string, number>;
};

export type ReportFilterChange = (selection: ReportFilterSelection) => void;

export type ReportChartProps = { chart: ReportChart; selection: ReportFilterSelection };

/** A Plotly trace or layout, passed through as plain JSON. */
export type PlotlyJson = Record<string, unknown>;

export type MapPointGroup = { name: string; color: string; points: ReportDataPoint[] };

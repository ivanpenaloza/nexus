/** What the Nexus API returns. Mirrors api/nexus_api/schemas.py. */

export type Health = { status: string; environment: 'local' | 'dev' | 'production' };

export type Role = 'viewer' | 'editor' | 'owner';
export type Stage = 'development' | 'candidate' | 'production' | 'retired';
export type EvaluationStatus = 'queued' | 'running' | 'succeeded' | 'failed';
export type Unit = 'ratio' | 'number' | 'percent';

export type Project = {
  key: string;
  name: string;
  description: string;
  created_by: string;
  created_at: string;
  role: Role;
  models: number;
  evaluations: number;
  /** Invented data, created by the seed. */
  is_sample: boolean;
};

export type Member = { user: string; role: Role };

export type ModelVersion = {
  version: number;
  stage: Stage;
  notes: string;
  created_by: string;
  created_at: string;
};

export type Model = {
  key: string;
  name: string;
  model_type: string;
  description: string;
  created_by: string;
  created_at: string;
  versions: ModelVersion[];
};

export type KpiInfo = {
  name: string;
  label: string;
  description: string;
  higher_is_better: boolean;
  unit: Unit;
  needs: string[];
};

export type ModelType = {
  name: string;
  label: string;
  roles: Record<string, string>;
  optional_roles: Record<string, string>;
  kpis: KpiInfo[];
  graphics: string[];
};

export type UploadColumn = {
  name: string;
  kind: 'number' | 'text' | 'other';
  distinct: number;
  examples: string[];
};

export type Upload = {
  id: number;
  filename: string;
  size_bytes: number;
  rows: number;
  columns: UploadColumn[];
  created_at: string;
};

export type Check = { kpi: string; operator: '>=' | '>' | '<=' | '<'; threshold: number };

export type NewEvaluation = {
  name: string;
  model: string;
  version: number | null;
  upload_id: number;
  columns: Record<string, string | string[]>;
  options: Record<string, number>;
  segments: string[];
  checks: Check[];
  /** First and last day of the records, as 2026-09-30. */
  data_from: string | null;
  data_to: string | null;
};

export type Evaluation = {
  id: number;
  name: string;
  status: EvaluationStatus;
  model: string;
  model_name: string;
  model_type: string;
  version: number | null;
  filename: string;
  rows: number | null;
  headline: { label: string; value: number | null; unit: Unit }[];
  checks_passed: boolean | null;
  error: string | null;
  created_by: string;
  created_at: string;
  finished_at: string | null;
};

export type ReportKpi = {
  name: string;
  label: string;
  value: number | null;
  unit: Unit;
  higher_is_better: boolean;
  description: string;
};

export type ReportSegment = {
  column: string;
  value: string;
  rows: number;
  kpis: Record<string, number | null>;
};

export type ReportClass = {
  class: string;
  precision: number;
  recall: number;
  f1: number;
  records: number;
};

export type ReportCheck = Check & { value: number | null; passed: boolean };

export type Series = { name: string; x: (number | string)[]; y: number[] };

type ChartBase = { graphic: string; title: string; description: string };

export type XyChart = ChartBase & {
  type: 'line' | 'bar' | 'scatter';
  x_axis: string;
  y_axis: string;
  series: Series[];
};

export type HeatmapChart = ChartBase & {
  type: 'heatmap';
  x_axis: string;
  y_axis: string;
  x_labels: string[];
  y_labels: string[];
  values: number[][];
};

export type TableChart = ChartBase & {
  type: 'table';
  columns: string[];
  rows: (string | number)[][];
};

export type MapPoint = { lat: number; lng: number; id: string; details: Record<string, string> };
export type MapCell = { lat: number; lng: number; count: number; value: number | null };

export type MapChart = ChartBase & {
  type: 'map';
  color_by: string;
  ordered: boolean;
  records: number;
  cell_size: number;
  cells: MapCell[];
  groups: { name: string; points: MapPoint[] }[];
};

export type Chart = XyChart | HeatmapChart | TableChart | MapChart;

export type Report = {
  model_type: string;
  rows: number;
  rows_dropped: number;
  kpis: ReportKpi[];
  segments: ReportSegment[];
  classes: ReportClass[];
  charts: Chart[];
  checks: ReportCheck[];
};

export type EvaluationDetail = Evaluation & {
  columns: Record<string, string | string[]>;
  options: Record<string, number>;
  segments: string[];
  data_from: string | null;
  data_to: string | null;
  report: Report | null;
};

/** KPIs of a state or of the whole country. */
export type PlaceValues = {
  rows: number;
  /** Cases of the rarer outcome; only a binary model has them. */
  events: number | null;
  average_score: number | null;
  kpis: Record<string, number | null>;
};

/** `code` is the two-digit INEGI code of the state; `few` means too few cases for KPIs. */
export type Region = PlaceValues & { code: string; few: boolean };

export type PlacesEvaluation = PlaceValues & {
  id: number;
  name: string;
  version: number | null;
  data_from: string | null;
  data_to: string | null;
  checks: ReportCheck[];
  regions: Region[];
};

export type Places = { kpis: Omit<KpiInfo, 'needs'>[]; evaluations: PlacesEvaluation[] };

export type Activity = {
  id: number;
  at: string;
  user_name: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
};

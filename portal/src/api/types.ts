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

export type Member = { email: string; role: Role };

export type ModelVersion = {
  version: number;
  stage: Stage;
  notes: string;
  /** The training run that made it, when someone said which. */
  training_run: string | null;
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

/** Kinds of map a project can add. Each has its component in src/tools/maps/map-kinds.ts. */
export type MapKind = 'country_map' | 'street_map' | 'area_map' | 'column_map';

/** Longitude and latitude. */
export type Position = [number, number];

/** States together, or a polygon drawn on the map. */
export type AreaShape =
  { states: string[]; polygon?: undefined } | { polygon: Position[]; states?: undefined };
export type Area = { id: string; name: string } & AreaShape;

export type MapSettings = {
  /** The state where the map opens; the whole country when empty. */
  state?: string | null;
  areas: Area[];
};

/** A map that someone added to the project. */
export type Tool = {
  id: number;
  kind: MapKind;
  name: string;
  settings: MapSettings;
  created_by: string;
  created_at: string;
};
export type ToolChange = Partial<Pick<Tool, 'kind' | 'name' | 'settings'>>;

/** KPIs of a state or of the whole country. */
export type PlaceValues = {
  rows: number;
  /** Cases of the rarer outcome; only a binary model has them. */
  events: number | null;
  average_score: number | null;
  /** What really happened: the share of events, or the average number. */
  average_outcome?: number | null;
  kpis: Record<string, number | null>;
};

/** The numbers of any place; `few` means too few cases for KPIs. */
export type PlaceNumbers = PlaceValues & { few: boolean };
export type Municipality = PlaceNumbers & { code: string };
export type SavedAreaNumbers = { id: string; numbers: PlaceNumbers | null };

export type Hexagon = {
  lng: number;
  lat: number;
  municipality: string | null;
  rows: number;
  average_score: number | null;
  average_outcome: number | null;
};
export type Hexagons = { metres: number; hexagons: Hexagon[] };

export type RecordOnMap = {
  lng: number;
  lat: number;
  id: string;
  prediction: number | string;
  outcome: number | string;
  details: Record<string, string>;
};
export type Records = { total: number; records: RecordOnMap[] };

type Border = GeoJSON.Feature<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  { code: string; name?: string }
>;
export type Borders = { type: 'FeatureCollection'; features: Border[] };
/** The municipalities of a state, and the exact border of the state. */
export type StateBorders = Borders & { outline: Border };

/** `code` is the two-digit INEGI code of the state; `few` means too few cases for KPIs. */
export type Region = PlaceNumbers & { code: string };

export type PlacesEvaluation = PlaceValues & {
  id: number;
  name: string;
  version: number | null;
  data_from: string | null;
  data_to: string | null;
  checks: ReportCheck[];
  /** Whether the records have coordinates. */
  has_positions: boolean;
  regions: Region[];
};

export type Places = { kpis: Omit<KpiInfo, 'needs'>[]; evaluations: PlacesEvaluation[] };

/** A KPI without its value: how to name it, write it and read it. */
export type KpiHead = Omit<KpiInfo, 'needs'>;

/** One training run: how it was set up and how good it was. */
export type TrainingRun = {
  id: string;
  name: string;
  /** The version it made, if any. */
  version: number | null;
  started_at: string | null;
  settings: Record<string, number | string>;
  /** File it was measured on -> KPI -> value. */
  results: Record<string, Record<string, number>>;
};
/** `connected` says whether this installation has a tool that records training. */
export type TrainingRuns = { connected: boolean; kpis: KpiHead[]; runs: TrainingRun[] };
export type TrainingCurve = { name: string; steps: number[]; values: number[] };

export type HistoryEvaluation = {
  id: number;
  name: string;
  version: number | null;
  data_from: string | null;
  data_to: string | null;
  kpis: Record<string, number | null>;
  checks: ReportCheck[];
};
export type History = { kpis: KpiHead[]; evaluations: HistoryEvaluation[] };

/** How far the difference between two evaluations could move by luck, for each KPI. */
export type Margins = {
  same_records: boolean;
  rounds: number;
  confidence: number;
  ranges: Record<string, [number, number]>;
};

/** The charts of the Compare page. Each is in src/compare/chart-kinds.tsx. */
export type ComparisonChart =
  | 'kpis'
  | 'curves'
  | 'luck'
  | 'settings'
  | 'learning'
  | 'recipe'
  | 'history'
  | 'parallel'
  | 'scatter'
  | 'confusion'
  | 'table';

export type ComparisonSettings = {
  evaluations: number[];
  /** The evaluation that the others are compared against. */
  baseline: number;
  hidden: number[];
  charts: ComparisonChart[];
};
export type SavedComparison = {
  id: number;
  name: string;
  settings: ComparisonSettings;
  created_by: string;
  created_at: string;
};

export type Activity = {
  id: number;
  at: string;
  user_name: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
};

export type ShareKind = 'project' | 'model' | 'evaluation' | 'comparison' | 'map';
export type SharePerson = {
  email: string;
  added_at: string;
  /** Empty when no message was sent to them. */
  sent_at: string | null;
  opened_at: string | null;
};
/** Something shared of a project, as its owners see it. */
export type Share = {
  number: number;
  key: string;
  kind: ShareKind;
  /** Of the evaluation, the comparison or the map. */
  id: number | null;
  model: string | null;
  name: string;
  about: string;
  /** Anyone who has the link can open it. */
  is_open: boolean;
  /** The comparison was changed after it was shared. */
  is_behind: boolean;
  created_by: string;
  created_at: string;
  people: SharePerson[];
};
export type Shares = { open_links: boolean; shares: Share[] };
export type NewShare = {
  kind: ShareKind;
  id?: number;
  model?: string;
  view?: Record<string, string>;
};
/** Makes the share if there is none. A thing has one link, so it changes who can open it. */
export type ShareRequest = NewShare & { email?: string; is_open?: boolean };
/** In the list "Shared with me". */
export type ReceivedShare = {
  key: string;
  kind: ShareKind;
  name: string;
  about: string;
  shared_by: string;
  shared_at: string;
  is_new: boolean;
};
/** What the page of a share starts with. */
export type SharedThing = {
  kind: ShareKind;
  id: number | null;
  model: string | null;
  view: Record<string, string>;
  name: string;
  shared_by: string;
  /** Of the person who opened it, if they logged in. */
  email: string | null;
};

export type ModelTypeInfo = {
  name: string;
  label: string;
  columns: Record<string, string>;
  kpis: { name: string; label: string }[];
  graphics: { name: string; title: string; kpi: string }[];
};

/** A Plotly figure as plain JSON, exactly as the KPI API returns it. */
export type PlotlyFigureSpec = { data: object[]; layout: object };

export type EvaluationReport = {
  model_type: string;
  rows: number;
  kpis: { name: string; label: string; summary: Record<string, number> }[];
  figures: { name: string; title: string; kpi: string; figure: PlotlyFigureSpec }[];
  skipped: { name: string; label: string; reason: string }[];
};

export type EvaluationRequest = { modelType: string; file: File; threshold: number };

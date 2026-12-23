import type { EvaluationReport, EvaluationRequest, ModelTypeInfo } from './types';

// Client for the Nexus KPI API, served on the same origin under /kpi.
const KPI_API_BASE = '/kpi';

export async function listModelTypes(): Promise<ModelTypeInfo[]> {
  // cast: response.json() returns any; the API's shape is asserted, not validated
  return (await parse(await fetch(`${KPI_API_BASE}/model-types`))) as ModelTypeInfo[];
}

export async function evaluateModel(request: EvaluationRequest): Promise<EvaluationReport> {
  const body = new FormData();
  body.append('model_type', request.modelType);
  body.append('threshold', String(request.threshold));
  body.append('file', request.file);
  const response = await fetch(`${KPI_API_BASE}/evaluate`, { method: 'POST', body });
  // cast: response.json() returns any; the API's shape is asserted, not validated
  return (await parse(response)) as EvaluationReport;
}

async function parse(response: Response): Promise<unknown> {
  if (response.ok) return response.json();
  let detail = `${response.status} ${response.statusText}`;
  try {
    // cast: FastAPI error bodies are `{ detail: string }`
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === 'string') detail = body.detail;
  } catch {
    // Not JSON (for example a gateway error page): keep the status text.
  }
  throw new Error(detail);
}

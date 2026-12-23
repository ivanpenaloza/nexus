import type { ReportChart } from '#core/components/report-charts/types';

/** The fields of an `EvaluationReport` resource that Studio reads. */
export type EvaluationReportRecord = {
  metadata?: {
    name?: string;
    namespace?: string;
    labels?: Record<string, string>;
    creationTimestamp?: string;
  };
  spec?: {
    title?: string;
    charts?: ReportChart[];
    sourcePipelineRun?: { name?: string };
  };
};

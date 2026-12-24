import { Tag } from 'baseui/tag';

import type { EvaluationStatus, Stage } from '../api/types';
import type { TagKind } from 'baseui/tag';

const STATUS: Record<EvaluationStatus, { label: string; kind: TagKind }> = {
  queued: { label: 'Waiting', kind: 'neutral' },
  running: { label: 'Running', kind: 'accent' },
  succeeded: { label: 'Finished', kind: 'positive' },
  failed: { label: 'Failed', kind: 'negative' },
};

const STAGE: Record<Stage, { label: string; kind: TagKind }> = {
  development: { label: 'Development', kind: 'neutral' },
  candidate: { label: 'Candidate', kind: 'accent' },
  production: { label: 'Production', kind: 'positive' },
  retired: { label: 'Retired', kind: 'neutral' },
};

function Label({ label, kind }: { label: string; kind: TagKind }) {
  return (
    <Tag
      closeable={false}
      kind={kind}
      hierarchy="secondary"
      overrides={{ Root: { style: { marginLeft: 0, marginTop: 0, marginBottom: 0 } } }}
    >
      {label}
    </Tag>
  );
}

export function StatusTag({ status }: { status: EvaluationStatus }) {
  return <Label {...STATUS[status]} />;
}

export function StageTag({ stage }: { stage: Stage }) {
  return <Label {...STAGE[stage]} />;
}

/** Marks a project whose data is invented. */
export function SampleTag() {
  return <Label label="Sample data" kind="neutral" />;
}

/** Whether an evaluation met its thresholds; nothing when it had none. */
export function ChecksTag({ passed }: { passed: boolean | null }) {
  if (passed === null) return null;
  return passed ? (
    <Label label="Thresholds met" kind="positive" />
  ) : (
    <Label label="Threshold missed" kind="warning" />
  );
}

export const STAGE_LABELS: Record<Stage, string> = {
  development: 'Development',
  candidate: 'Candidate',
  production: 'Production',
  retired: 'Retired',
};

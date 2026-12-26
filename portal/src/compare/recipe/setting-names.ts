/** How a setting of a training run is called on the screens. */
type SettingInfo = {
  label: string;
  /** Drawn on a scale where each step multiplies: 0.01 to 0.1 is as far as 0.1 to 1. */
  isLog?: boolean;
  /** A ready-made filter: the runs with at most this value. */
  preset?: { label: string; atMost: number };
};

const TREE_DEPTH = {
  label: 'Tree depth',
  preset: { label: 'Shallow trees', atMost: 3 },
};
const LEARNING_RATE = {
  label: 'Learning rate',
  isLog: true,
  preset: { label: 'Slow learners', atMost: 0.05 },
};

/**
 * Settings that have a friendly name, in the order in which the charts show them. The rest are
 * shown after these, with the name that the training code gave them.
 */
const KNOWN: Record<string, SettingInfo> = {
  customers: { label: 'Customers' },
  max_depth: TREE_DEPTH,
  eta: LEARNING_RATE,
  learning_rate: LEARNING_RATE,
  subsample: { label: 'Rows per tree' },
  colsample_bytree: { label: 'Columns per tree' },
  min_child_weight: { label: 'Smallest leaf' },
  reg_lambda: { label: 'Regularisation' },
  trained_on: { label: 'Trained on' },
  features: { label: 'Columns used' },
  objective: { label: 'Objective' },
  eval_metric: { label: 'Watched while training' },
  seed: { label: 'Seed' },
  nthread: { label: 'Processors' },
};
const ORDER = Object.keys(KNOWN);

export function settingInfo(name: string): SettingInfo {
  return KNOWN[name] ?? { label: name };
}

export function bySettingOrder(a: string, b: string): number {
  const place = (name: string) => (name in KNOWN ? ORDER.indexOf(name) : ORDER.length);
  return place(a) - place(b) || a.localeCompare(b);
}

export function formatSetting(value: number | string | undefined): string {
  if (value === undefined) return '—';
  if (typeof value === 'string') return value;
  return Number.isInteger(value)
    ? value.toLocaleString('en-US')
    : value.toLocaleString('en-US', { maximumSignificantDigits: 3 });
}

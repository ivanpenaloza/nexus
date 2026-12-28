import type { Production, ProductionVersion } from '../../types';

const measured = (id: number, auc: number, ks: number): ProductionVersion['evaluation'] => ({
  id,
  name: `August, evaluation ${id}`,
  rows: 24000,
  kpis: [
    ...[{ name: 'gini', label: 'Gini', value: 0.606, unit: 'ratio' as const }],
    ...[{ name: 'auc', label: 'AUC', value: auc, unit: 'ratio' as const }],
    ...[{ name: 'ks', label: 'KS', value: ks, unit: 'ratio' as const }],
  ].map((kpi) => ({
    ...kpi,
    limit: kpi.name === 'auc' ? 'at least 75.0%' : null,
    passed: kpi.name === 'auc' ? auc >= 0.75 : null,
  })),
});

const month = (name: string, auc: number, evaluation: number) => ({
  month: name,
  auc,
  rows: 24000,
  evaluation,
});

export const PRODUCTION: Production = {
  live: 2,
  versions: [
    {
      version: 3,
      stage: 'candidate',
      notes: 'More customers',
      made_in_editor: true,
      learned: { days: ['2026-01-01', '2026-05-31'], rows: 12000, features: 9 },
      evaluation: measured(12, 0.808, 0.474),
      asked: null,
    },
    {
      version: 2,
      stage: 'production',
      notes: '',
      made_in_editor: true,
      learned: { days: ['2025-07-01', '2025-11-30'], rows: 5000, features: 9 },
      evaluation: measured(11, 0.803, 0.454),
      asked: null,
    },
    {
      version: 1,
      stage: 'retired',
      notes: '',
      made_in_editor: false,
      learned: null,
      evaluation: null,
      asked: null,
    },
  ],
  months: [
    {
      version: 3,
      points: [month('2026-08', 0.808, 12)],
    },
    {
      version: 2,
      points: [month('2026-08', 0.803, 11), month('2026-06', 0.794, 9)],
    },
  ],
  auc_limit: 0.75,
  shift: {
    version: 2,
    limit: 0.1,
    features: [
      { name: 'card_use', shift: 0.1698 },
      { name: 'payment_ratio', shift: 0.0276 },
    ],
    trained_rows: 5000,
    trained_days: ['2025-07-01', '2025-11-30'],
    new_rows: 24000,
    new_day: '2026-08-31',
  },
  no_shift: null,
  scorings: [
    {
      id: 4,
      version: 2,
      state: 'finished',
      day: '2026-08-31',
      rows: 24000,
      average: 0.112,
      address: 'acme-nexus-local-gold/cards/card-default-predictions/model_version=2',
      by: 'lucia@nexus.example',
      created_at: '2026-09-01T15:00:00Z',
      problem: null,
    },
  ],
  can_score: 2,
  scores_by_itself: false,
  stopped: null,
  no_score: null,
  pipeline: null,
};

import type { ColumnRule, Rules, Table, TableDetail, Tables, TableVersion } from '../types';

/** One story for tests: accounts and bureau go to gold, and with the outcomes, to a model. */
export const PROJECT = 'cards';

const column = (name: string, kind: ColumnRule['kind'], more: Partial<ColumnRule> = {}) => ({
  name,
  kind,
  required: false,
  least: null,
  most: null,
  day_first: false,
  ...more,
});

export const RULES: Rules = {
  columns: [
    column('account_id', 'id', { required: true }),
    column('day', 'day', { required: true }),
    column('full_name', 'personal'),
    column('card_use', 'number', { least: 0, most: 1.5 }),
    column('late_payments', 'whole'),
  ],
  key: ['account_id', 'day'],
  day: 'day',
  known_after: 0,
  outcome: null,
  adds: false,
  most_bad: 5,
};

const made = { created_by: 'lucia@nexus.example', created_at: '2026-12-24T15:00:00Z' };
const named = (key: string, name: string) => ({ key, name });
const CLEAN = named('clean-new-files', 'Clean new files');

const uploaded = (key: string, name: string, more: Partial<Table> = {}): Table => ({
  key,
  name,
  description: '',
  kind: 'table',
  state: 'ready',
  problem: null,
  levels: {
    bronze: { number: 2, rows: 24_000, bad_rows: null, at: made.created_at },
    silver: { number: 2, rows: 23_588, bad_rows: 412, at: made.created_at },
  },
  rows: 23_588,
  days: ['2026-01-31', '2026-08-31'],
  outcome: null,
  sources: [],
  used_by: [named('card-features', 'Card features')],
  in_production: [],
  pipeline: CLEAN,
  model: null,
  ...made,
  ...more,
});

export const ACCOUNTS = uploaded('card-accounts', 'Card accounts', {
  description: 'One row for each card and month',
});
export const BUREAU = uploaded('bureau', 'Credit bureau', {
  state: 'stopped',
  problem: '17.6% of the rows are bad, and the limit is 5%.',
  levels: {
    bronze: { number: 3, rows: 8000, bad_rows: 1408, at: made.created_at },
    silver: { number: 2, rows: 7990, bad_rows: 0, at: made.created_at },
  },
});
export const OUTCOMES = uploaded('outcomes', 'Card outcomes', {
  outcome: 'missed_payment',
  used_by: [named('training-card-default', 'Training set of Card default')],
});
export const EMPTY = uploaded('branches', 'Branch visits', {
  state: 'empty',
  levels: { bronze: null, silver: null },
  rows: null,
  days: null,
  used_by: [],
});
export const FEATURES = uploaded('card-features', 'Card features', {
  kind: 'shared',
  levels: { gold: { number: 4, rows: 23_588, bad_rows: null, at: made.created_at } },
  sources: [named('card-accounts', 'Card accounts'), named('bureau', 'Credit bureau')],
  used_by: [named('training-card-default', 'Training set of Card default')],
  pipeline: named('make-card-features', 'Make Card features'),
});
export const TRAINING = uploaded('training-card-default', 'Training set of Card default', {
  kind: 'training',
  levels: { training: { number: 1, rows: 14_100, bad_rows: null, at: made.created_at } },
  rows: 14_100,
  sources: [named('card-features', 'Card features'), named('outcomes', 'Card outcomes')],
  used_by: [],
  pipeline: named('training-set-of-card-default', 'Training set of Card default'),
  model: 'card-default',
});

export const TABLES: Tables = {
  buckets: {
    bronze: 'acme-nexus-local-bronze',
    silver: 'acme-nexus-local-silver',
    gold: 'acme-nexus-local-gold',
    ml: 'acme-nexus-local-ml',
  },
  tables: [ACCOUNTS, BUREAU, OUTCOMES, EMPTY, FEATURES, TRAINING],
};

const version = (more: Partial<TableVersion>): TableVersion => ({
  layer: 'silver',
  number: 2,
  is_current: true,
  state: 'ready',
  problem: null,
  address: 'acme-nexus-local-silver/cards/card-accounts/version=v0002',
  fingerprint: '9f2c4e1ab7d3'.padEnd(64, '0'),
  bytes: 2_400_000,
  rows: 23_588,
  columns: [
    { name: 'account_id', type: 'text', missing: 0 },
    { name: 'day', type: 'day', missing: 0 },
    { name: 'card_use', type: 'number', missing: 0.124 },
    { name: 'late_payments', type: 'whole', missing: 0 },
  ],
  sources: [],
  same_rules: true,
  detail: { days: ['2026-01-31', '2026-08-31'] },
  run: { pipeline: CLEAN.key, number: 7, state: 'succeeded' },
  ...made,
  ...more,
});

const bronze = (more: Partial<TableVersion>) =>
  version({
    layer: 'bronze',
    address: 'acme-nexus-local-bronze/raw/cards/card-accounts/version=v0002',
    rows: 24_000,
    ...more,
  });

export const ACCOUNTS_DETAIL: TableDetail = {
  ...ACCOUNTS,
  rules: RULES,
  settings: null,
  versions: [
    version({}),
    bronze({
      detail: {
        filename: 'accounts-august.csv',
        quarantine: {
          rows: 412,
          of: 24_000,
          share: 0.0172,
          reasons: [
            { reason: 'card_use: above 1.5', rows: 300 },
            { reason: 'the same row twice', rows: 112 },
          ],
          address: 'acme-nexus-local-bronze/quarantine/cards/card-accounts/version=v0002',
        },
      },
    }),
    version({ number: 1, is_current: false }),
    bronze({
      number: 1,
      is_current: false,
      same_rules: false,
      detail: {
        filename: 'accounts-july.csv',
        quarantine: { rows: 0, of: 20_000, share: 0, reasons: [] },
      },
    }),
  ],
};

export const FEATURES_DETAIL: TableDetail = {
  ...FEATURES,
  rules: null,
  settings: {
    name: 'card-features',
    base: 'card-accounts',
    columns: [],
    tables: [{ table: 'bureau', columns: ['score'], within: 45 }],
    least_found: 50,
  },
  versions: [
    version({
      layer: 'gold',
      number: 4,
      address: 'acme-nexus-local-gold/cards/card-features/version=v0004',
      sources: [
        { ...named('card-accounts', 'Card accounts'), layer: 'silver', number: 2 },
        { ...named('bureau', 'Credit bureau'), layer: 'silver', number: 2 },
      ],
      detail: { days: ['2026-01-31', '2026-08-31'], found: [{ table: 'bureau', share: 0.964 }] },
      run: { pipeline: 'make-card-features', number: 4, state: 'succeeded' },
    }),
  ],
};

export const TRAINING_DETAIL: TableDetail = {
  ...TRAINING,
  rules: null,
  settings: {
    features: 'card-features',
    outcomes: 'outcomes',
    test_share: 25,
    test_customers: 25,
    validation_share: 15,
    most_without: 2,
  },
  versions: [
    version({
      layer: 'training',
      number: 1,
      address: 'acme-nexus-local-ml/training-sets/cards/card-default/version=v0001',
      rows: 14_100,
      columns: [
        { name: 'account_id', type: 'text', missing: 0 },
        { name: 'score', type: 'whole', missing: 0.036 },
        { name: 'missed_payment', type: 'yes_no', missing: 0 },
      ],
      sources: [
        { ...named('card-features', 'Card features'), layer: 'gold', number: 4 },
        { ...named('outcomes', 'Card outcomes'), layer: 'silver', number: 2 },
      ],
      detail: {
        days: ['2026-01-31', '2026-08-31'],
        gap: 90,
        unused: 9488,
        parts: {
          train: {
            rows: 9000,
            customers: 1800,
            days: ['2026-01-31', '2026-05-02'],
            outcome: 0.081,
          },
          validation: {
            rows: 1600,
            customers: 320,
            days: ['2026-01-31', '2026-05-02'],
            outcome: 0.079,
          },
          test: { rows: 3500, customers: 1100, days: ['2026-08-01', '2026-08-31'], outcome: 0.085 },
        },
      },
      run: { pipeline: 'training-set-of-card-default', number: 1, state: 'succeeded' },
    }),
  ],
};

import { customerOf } from '../../data/rules';

import type { TableDetail, TrainingSetIn } from '../../data/types';
import type { SharedTableChange } from '../types';

/** The part of a table of gold that this screen can change. */
export type GoldSettings = Omit<SharedTableChange, 'then_prepare'>;

/** What the person has ticked: the features of each source, and what the model learns to say. */
export type Choice = {
  /** Source -> its chosen features. A source that is not here is not used. */
  features: Record<string, string[]>;
  outcomes: string | null;
  /** How many customers of each hundred only choose the best training. */
  validation: number;
};

export const USUAL = { test_share: 20, test_customers: 25, validation_share: 15, most_without: 2 };
const SPLITS = [15, 20, 30];

/** The features that a clean table can give: never who, when, nor anything personal. */
export const featuresOf = ({ rules }: TableDetail): string[] =>
  (rules?.columns ?? [])
    .filter(({ name, kind }) => !['id', 'personal'].includes(kind) && name !== rules?.day)
    .map(({ name }) => name);

/** Why a table cannot be joined with the others, or null when it can. */
export function whyNot(table: TableDetail): string | null {
  if (!table.rules || !customerOf(table.rules)) return 'Does not say who the customer is';
  if (!table.rules.day) return 'Does not say the day';
  return table.levels.silver ? null : 'Has no clean data yet';
}

export function goldSettings(gold: TableDetail): GoldSettings {
  const { base, columns, tables, least_found } = gold.settings as unknown as GoldSettings;
  return { base, columns, tables, least_found };
}

/** What the table and the training set are made with now. In them, no columns means all. */
export function choiceOf(
  gold: GoldSettings,
  sources: TableDetail[],
  training: Partial<TrainingSetIn>,
  usualOutcomes: string | null
): Choice {
  const all = new Map(sources.map((source) => [source.key, featuresOf(source)]));
  const used = [{ table: gold.base, columns: gold.columns }, ...gold.tables];
  return {
    features: Object.fromEntries(
      used.map(({ table, columns }) => {
        const has = all.get(table) ?? [];
        return [table, columns.length ? has.filter((name) => columns.includes(name)) : has];
      })
    ),
    outcomes: training.outcomes ?? usualOutcomes,
    validation: training.validation_share ?? USUAL.validation_share,
  };
}

/** The settings of the table with what the person chose. The rest of them stays the same. */
export function settingsWith(
  before: GoldSettings,
  sources: TableDetail[],
  { features }: Choice
): GoldSettings {
  const packed = (source: TableDetail) => {
    const all = featuresOf(source);
    const chosen = all.filter((name) => features[source.key]?.includes(name));
    return chosen.length === all.length ? [] : chosen;
  };
  const base = sources.find(({ key }) => key === before.base);
  const within = new Map(before.tables.map((one) => [one.table, one.within]));
  // Those that were there keep their order, because it can change the names of the columns.
  const order = [...within.keys()];
  const place = ({ key }: TableDetail) => (within.has(key) ? order.indexOf(key) : order.length);
  return {
    ...before,
    columns: base ? packed(base) : before.columns,
    tables: sources
      .filter(({ key }) => key !== before.base && features[key]?.length)
      .sort((a, b) => place(a) - place(b))
      .map((source) => ({
        table: source.key,
        columns: packed(source),
        within: within.get(source.key) ?? null,
      })),
  };
}

export const countFeatures = ({ features }: Choice) =>
  Object.values(features).reduce((sum, names) => sum + names.length, 0);

/** Whether two choices give the same features, whatever the order of the clicks. */
export function sameFeatures(a: Choice, b: Choice): boolean {
  const flat = ({ features }: Choice) =>
    Object.entries(features)
      .flatMap(([table, names]) => names.map((name) => `${table}/${name}`))
      .sort()
      .join();
  return flat(a) === flat(b);
}

export const sameSet = (a: Choice, b: Choice) =>
  a.outcomes === b.outcomes && a.validation === b.validation;

/** What is missing before it can run, or null. */
export function problemOf(choice: Choice, base: TableDetail | undefined): string | null {
  if (!countFeatures(choice)) return 'Choose one feature or more.';
  if (base && !choice.features[base.key]?.length) {
    return `Choose one feature or more of ${base.name}: the table begins with it.`;
  }
  return null;
}

export function toggleSource(choice: Choice, source: TableDetail): Choice {
  const { [source.key]: now, ...others } = choice.features;
  const features = now?.length ? others : { ...others, [source.key]: featuresOf(source) };
  return { ...choice, features };
}

export function toggleFeature(choice: Choice, source: TableDetail, name: string): Choice {
  const now = choice.features[source.key] ?? [];
  const next = featuresOf(source).filter((one) => (one === name) !== now.includes(one));
  return { ...choice, features: { ...choice.features, [source.key]: next } };
}

/** The usual ones, and the one in use when someone chose another. */
export const splitsWith = (now: number) =>
  [...new Set([...SPLITS, now])]
    .sort((a, b) => a - b)
    .map((share) => ({ id: String(share), label: `${100 - share} / ${share}` }));

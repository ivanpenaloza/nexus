import type { BlockInfo, Field } from '../types';

/** What people typed: block -> setting -> value. Only settings that were touched are in it. */
export type Typed = Record<string, Record<string, unknown>>;

export type Group = { id: string; title: string; fields: Field[] };

/** The settings that can be changed for one run, block by block. */
export const groupsOf = (blocks: BlockInfo[]): Group[] =>
  blocks
    .map(({ id, title, fields }) => ({
      id,
      title,
      fields: fields.filter((field) => field.per_run && field.kind !== 'data'),
    }))
    .filter((group) => group.fields.length > 0);

/** A number is kept as it was typed until it is read here. */
function valueOf(field: Field, typed: unknown): unknown {
  if (field.kind !== 'number' || typeof typed !== 'string') return typed;
  return typed.trim() === '' ? undefined : Number(typed);
}

export const isChanged = (field: Field, typed: unknown) =>
  typed !== undefined && JSON.stringify(valueOf(field, typed)) !== JSON.stringify(field.value);

/** Why a value cannot be used, or nothing. */
export function problemOf(field: Field, typed: unknown): string | undefined {
  if (typed === undefined) return undefined;
  const value = valueOf(field, typed);
  if (field.kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'Write a number.';
    const { min, max } = field;
    const isOut = (min !== null && value < min) || (max !== null && value > max);
    if (!isOut) return undefined;
    if (min !== null && max !== null) return `Write a number from ${min} to ${max}.`;
    return min !== null ? `Write ${min} or more.` : `Write ${max} or less.`;
  }
  const isKnown = (one: unknown) => field.options.some((option) => option === one);
  if (field.kind === 'choice' && !isKnown(value)) return `Use ${field.options.join(' or ')}.`;
  if (field.kind === 'choices' && !(Array.isArray(value) && value.every(isKnown)))
    return `Use a list with ${field.options.join(', ')}.`;
  if (field.kind === 'switch' && typeof value !== 'boolean') return 'Use true or false.';
  if (field.kind === 'text' && typeof value !== 'string') return 'Write a text between quotes.';
  return undefined;
}

export type Change = { block: string; title: string; field: Field; value: unknown };

/** The settings that differ from those of the pipeline. */
export const changesOf = (groups: Group[], typed: Typed): Change[] =>
  groups.flatMap(({ id, title, fields }) =>
    fields
      .filter((field) => isChanged(field, typed[id]?.[field.name]))
      .map((field) => ({ block: id, title, field, value: valueOf(field, typed[id][field.name]) }))
  );

/** The first setting that cannot be used. */
export function firstProblem(groups: Group[], typed: Typed): string | undefined {
  for (const { id, fields } of groups) {
    for (const field of fields) {
      const problem = problemOf(field, typed[id]?.[field.name]);
      if (problem) return `${field.label}: ${problem}`;
    }
  }
  return undefined;
}

export function toSend(changes: Change[]): Typed {
  const settings: Typed = {};
  for (const { block, field, value } of changes) {
    settings[block] = { ...settings[block], [field.name]: value };
  }
  return settings;
}

/** Every setting of the run as JSON, with the day. */
export function asJson(day: string, groups: Group[], typed: Typed): string {
  const settings = Object.fromEntries(
    groups.map(({ id, fields }) => [
      id,
      Object.fromEntries(
        fields.map((field) => [
          field.name,
          valueOf(field, typed[id]?.[field.name] ?? field.value) ?? null,
        ])
      ),
    ])
  );
  return JSON.stringify({ as_of: day, settings }, null, 2);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads what was written as JSON: the day and the settings, or what is wrong with it. */
export function readJson(
  text: string,
  groups: Group[]
): { day?: string; typed: Typed } | { problem: string } {
  let whole: unknown;
  try {
    whole = JSON.parse(text);
  } catch {
    return { problem: 'This is not valid JSON yet. Check the commas, quotes and brackets.' };
  }
  if (!isObject(whole)) return { problem: 'Write one object, between { and }.' };
  const { as_of: day, settings = {}, ...rest } = whole;
  const [unknown] = Object.keys(rest);
  if (unknown) return { problem: `"${unknown}" is not known here. Use as_of and settings.` };
  if (day !== undefined && (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)))
    return { problem: 'as_of must be a day such as "2026-12-24".' };
  if (!isObject(settings)) return { problem: 'settings must be an object.' };
  const typed: Typed = {};
  for (const [block, values] of Object.entries(settings)) {
    const group = groups.find(({ id }) => id === block);
    if (!group || !isObject(values)) return { problem: `${block} has no settings to change here.` };
    for (const name of Object.keys(values)) {
      if (!group.fields.some((field) => field.name === name))
        return { problem: `${block}.${name} cannot be changed for one run.` };
    }
    typed[block] = values;
  }
  return { day: day as string | undefined, typed };
}

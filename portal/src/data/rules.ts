import type { ColumnKind, ColumnRule, FirstIdea, Rules } from './types';

/** What a person can choose is the same that `Rules` accepts in blocks/nexus_blocks/rules.py. */
export const MOST_KEY = 5;

/** The first idea of a file, with what a file cannot say left as usual. */
export const toRules = (idea: FirstIdea): Rules => ({
  key: idea.key,
  day: idea.day,
  outcome: idea.outcome,
  columns: idea.columns.map((column) => ({ least: null, most: null, ...column })),
  known_after: 0,
  adds: false,
  most_bad: 5,
});

export const customerOf = ({ columns }: Pick<Rules, 'columns'>) =>
  columns.find((column) => column.kind === 'id')?.name ?? null;

export const isNumber = (kind: ColumnKind) => kind === 'whole' || kind === 'number';
export const canBeOutcome = (kind: ColumnKind) => kind === 'yes_no' || isNumber(kind);

const isSame = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const usualKey = (rules: Rules) =>
  [customerOf(rules), rules.day].filter((name) => name !== null) as string[];

/** Keeps the parts of the rules in agreement after one of them changed. */
function settled(before: Rules, after: Rules): Rules {
  const kindOf = new Map(after.columns.map(({ name, kind }) => [name, kind]));
  const day = after.day && kindOf.get(after.day) === 'day' ? after.day : null;
  const next = { ...after, day };
  // Until someone chooses other columns, a row is a customer on a day.
  const key = isSame(before.key, usualKey(before)) ? usualKey(next) : next.key;
  next.key = key.filter((name) => kindOf.get(name) !== 'personal');
  const canSay =
    next.outcome && day && customerOf(next) && canBeOutcome(kindOf.get(next.outcome) ?? 'text');
  return { ...next, outcome: canSay ? next.outcome : null };
}

export function withKind(rules: Rules, name: string, kind: ColumnKind): Rules {
  const columns = rules.columns.map((column): ColumnRule => {
    if (column.name === name) {
      const limits = isNumber(kind) ? {} : { least: null, most: null };
      return { ...column, ...limits, kind };
    }
    // Only one column says who the customer is.
    return kind === 'id' && column.kind === 'id' ? { ...column, kind: 'text' } : column;
  });
  const day = rules.day ?? (kind === 'day' ? name : null);
  return settled(rules, { ...rules, columns, day });
}

export function withCustomer(rules: Rules, name: string | null): Rules {
  if (name) return withKind(rules, name, 'id');
  const now = customerOf(rules);
  return now ? withKind(rules, now, 'text') : rules;
}

export const withDay = (rules: Rules, day: string | null) => settled(rules, { ...rules, day });

/** A row without these says nothing, so they can never be empty. */
export const isNeeded = (rules: Rules, column: ColumnRule) =>
  column.kind === 'id' || [...rules.key, rules.day, rules.outcome].includes(column.name);

/** Why the rules cannot be used, or nothing. */
export function problemOf(rules: Rules): string | undefined {
  const wrong = rules.columns.find(
    ({ least, most }) => least !== null && most !== null && least > most
  );
  if (wrong) return `The smallest value of ${wrong.name} is above the largest one.`;
  if (!rules.key.length) return 'Choose the columns that say which row it is.';
  if (rules.key.length > MOST_KEY)
    return `Choose ${MOST_KEY} columns or fewer to say which row it is.`;
  return undefined;
}

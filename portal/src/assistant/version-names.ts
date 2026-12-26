/** The part of the names that tells the bars apart: only the versions, when the model is one. */
export function shortNames(names: string[]): string[] {
  const parts = names.map((name) => /^(.*) v(\d+)$/.exec(name));
  const isOneModel = parts.every((part) => part && part[1] === parts[0]?.[1]);
  return isOneModel ? parts.map((part) => `Version ${part?.[2]}`) : names;
}

import { formatDate } from '../components/format';

import type { NewShare, Share, ShareKind, SharePerson } from '../api/types';

/** What can be shared, with the words that tell it apart. `about` is as in the API. */
export type Shareable = NewShare & { name: string; about: string };

export const KIND_WORDS: Record<ShareKind, string> = {
  project: 'Project',
  model: 'Model',
  evaluation: 'Report',
  comparison: 'Comparison',
  map: 'Map',
};

/** What whoever receives it will see, and what they will not. */
export function whatTheySee({ kind, about }: Shareable): { sees: string; not: string } {
  switch (kind) {
    case 'project':
      return {
        sees: 'Every model, evaluation, comparison and map of this project.',
        not: 'Pipelines, people and activity stay private.',
      };
    case 'model':
      return {
        sees: 'This model, its versions and its evaluations.',
        not: 'Not the maps, or the rest of the project.',
      };
    case 'evaluation':
      return {
        sees: `Only this report: ${about}.`,
        not: 'No other month, and not the model or the project.',
      };
    case 'comparison':
      return {
        sees: `Only this comparison and its ${about}.`,
        not: 'No other evaluation, and not the project.',
      };
    case 'map':
      return {
        sees: 'Only this map, with every month and version.',
        not: 'No other map, and not the reports.',
      };
  }
}

export const isSame = (share: Share, what: Shareable) =>
  share.kind === what.kind &&
  share.id === (what.id ?? null) &&
  share.model === (what.model ?? null);

export const toShareable = (share: Share): Shareable => ({
  kind: share.kind,
  id: share.id ?? undefined,
  model: share.model ?? undefined,
  name: share.name,
  about: share.about,
});

/** Who can open it, in a few words: "2 people, and anyone with the link". */
export function whoCanOpen({ is_open, people }: Share, areLinksAllowed: boolean): string {
  const count = people.length === 1 ? '1 person' : `${people.length} people`;
  if (!is_open || !areLinksAllowed) return people.length ? count : '';
  return people.length ? `${count}, and anyone with the link` : 'Anyone with the link';
}

export function stateOf({ opened_at, sent_at }: SharePerson): string {
  if (opened_at) return `Opened ${formatDate(opened_at)}`;
  if (sent_at) return `Not opened yet. Email sent ${formatDate(sent_at)}`;
  return 'Not opened yet. No email was sent: tell them to look in “Shared with me”';
}

export const linkOf = (key: string) => `${window.location.origin}/s/${key}`;

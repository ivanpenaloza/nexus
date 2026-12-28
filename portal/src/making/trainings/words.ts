import { bySettingOrder, formatSetting, settingInfo } from '../../compare/recipe/setting-names';
import { dayAndClock } from '../../pipelines/time';
import { isMoving } from '../hooks';

import type { MarkName } from '../../pipelines/marks';
import type { Training, TrainingState } from '../types';

export const STATES: Record<TrainingState, { word: string; mark: MarkName }> = {
  waiting: { word: 'Waiting', mark: 'waiting' },
  checking: { word: 'Checking the code', mark: 'running' },
  training: { word: 'Training', mark: 'running' },
  finished: { word: 'Finished', mark: 'finished' },
  failed: { word: 'Failed', mark: 'failed' },
  stopped: { word: 'Stopped', mark: 'stopped' },
};

/** The state in words; while it waits, also what for. */
export function stateOf({ state, waits_for }: Pick<Training, 'state' | 'waits_for'>) {
  const now = STATES[state];
  if (state !== 'waiting') return now;
  if (waits_for === 'machine') return { ...now, word: 'Turning on its machine' };
  if (waits_for === 'turn') return { ...now, word: 'Waiting for other trainings' };
  return now;
}

const MINUTE = 60_000;

/** "just now", "4 min ago", "3 h ago", "2 days ago" */
export function agoOf(at: string, now = Date.now()): string {
  const mins = Math.floor((now - Date.parse(at)) / MINUTE);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}

type Going = Pick<Training, 'state' | 'long' | 'saved_at' | 'resumed'>;

/** What to know of a long training, or of one that was interrupted. Empty for the others. */
export function factsOf(training: Going, now = Date.now()): string[] {
  const { state, long, saved_at, resumed = 0 } = training;
  const facts = long ? ['Long training'] : [];
  // Once it ends, what was saved on the way no longer matters.
  if (saved_at && isMoving(training)) facts.push(`Progress saved ${agoOf(saved_at, now)}`);
  if (resumed > 0) {
    const will = state === 'waiting';
    // It can stop before it saved anything, and then there is nothing to go on from.
    if (saved_at) facts.push(`It ${will ? 'will go' : 'went'} on from its saved progress`);
    else facts.push(`It ${will ? 'will start' : 'started'} again after an interruption`);
  }
  return facts;
}

/** "Just now", "Yesterday, 17:20" */
export function whenOf(at: string | null, now = Date.now()): string {
  if (!at) return '—';
  return now - Date.parse(at) < 2 * MINUTE ? 'Just now' : dayAndClock(at, now);
}

/** Made in the editor in the last hour. */
export const isNew = (training: Training, now = Date.now()) =>
  training.source === 'editor' &&
  training.started_at !== null &&
  now - Date.parse(training.started_at) < 60 * MINUTE;

const RATE = ['learning_rate', 'eta'];

/** Trees and networks give another name to the same thing. */
export const learningRateOf = ({ settings }: Pick<Training, 'settings'>) =>
  settings.learning_rate ?? settings.eta;

/** Settings that networks have and the names of the Compare page do not. */
const NAMES: Record<string, string> = {
  layers: 'Hidden layers',
  alpha: 'Penalty for size',
  batch_size: 'Rows in each step',
  dropout: 'Part left out at random',
  weight_decay: 'Weight decay',
  epochs: 'Most epochs',
  rounds: 'Most rounds',
};

export const nameOfSetting = (name: string) => NAMES[name] ?? settingInfo(name).label;
export const sayValue = (value: number | string | undefined) =>
  value === undefined ? 'Not used' : formatSetting(value);

/** The settings without the learning rate, which has a place of its own. */
export const otherSettings = (names: string[]) =>
  names.filter((name) => !RATE.includes(name)).sort(bySettingOrder);

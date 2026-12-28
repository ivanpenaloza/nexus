import { bySettingOrder, formatSetting, settingInfo } from '../../compare/recipe/setting-names';
import { dayAndClock } from '../../pipelines/time';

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

const MINUTE = 60_000;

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

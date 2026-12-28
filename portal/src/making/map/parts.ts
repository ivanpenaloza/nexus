import { dataPath, tablePath } from '../../data/paths';
import { counted } from '../../data/words';
import { editorPath, flowPath, modelPath, productionPath } from '../paths';

import type { System } from '../types';
import type { Technology } from './technologies';

export type SystemModel = System['models'][number];

/** Somewhere outside, something that runs, a place that keeps versions, or a tool that shows. */
export type PartKind = 'source' | 'job' | 'store' | 'tool';

export type Part = {
  id: string;
  name: string;
  /** A few words under the name. */
  small: string;
  kind: PartKind;
  box: { left: number; top: number; width: number; height: number };
  about: string;
  /** Where it runs or is kept. Not said when the technology already says it. */
  place: string | null;
  /** The tools that do its work, with their logo. */
  uses?: Technology[];
  /** What there is now in this project. */
  now: string;
  link: { label: string; to: string } | null;
  /** Said on the map too: nothing here looks as if it worked when it does not. */
  isBuilt: boolean;
};

/** The size of the drawing. Every place in it is in these units. */
export const WIDTH = 1360;
export const HEIGHT = 800;
/** Tables of features that fit between the two bars. */
const MOST_TABLES = 3;

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
});
const drum = (left: number, top: number) => box(left, top, 140, 112);

const NOT_CONNECTED = 'Not connected yet. Today the data comes in files that people upload.';

/** Every part of the drawing, with what there is now in the project. */
export function partsOf(project: string, system: System, model: SystemModel | undefined): Part[] {
  const { data, features } = system;
  const toData = { label: 'Open the data', to: dataPath(project) };
  const toFlow = { label: 'Open data and features', to: flowPath(project) };
  const toTrainings = model && { label: 'See its trainings', to: modelPath(project, model.key) };
  const toEditor = model && { label: 'Open the editor', to: editorPath(project, model.key) };
  const toProduction = model && {
    label: 'Open production',
    to: productionPath(project, model.key),
  };
  const toModels = { label: 'Register a model', to: `/p/${project}` };
  const noModel = 'This project has no model yet';
  const made = features.tables.filter((table) => table.version !== null);
  const used = made.reduce((sum, table) => sum + table.features, 0);
  const live = model?.live ? `Version ${model.live} is in production` : 'No version in production';
  const outside = (id: string, name: string, top: number, about: string): Part => ({
    id,
    name,
    small: 'Not connected yet',
    kind: 'source',
    box: box(22, top, 150, 48),
    about,
    place: 'Outside Nexus',
    now: NOT_CONNECTED,
    link: null,
    isBuilt: false,
  });

  return [
    outside('lake', 'Data lake', 52, 'The big store of the bank.'),
    outside('db', 'Databases', 110, 'The systems of the bank.'),
    {
      id: 'files',
      name: 'Files',
      small: 'CSV or Parquet',
      kind: 'source',
      box: box(22, 168, 150, 48),
      about: 'A file that a person or another team sends. Someone uploads it here.',
      place: 'Outside Nexus',
      now: data.newest_file ? `The newest one: ${data.newest_file}` : 'No file yet',
      link: toData,
      isBuilt: true,
    },
    outside('other', 'Other systems', 226, 'Any system that can send data.'),
    {
      id: 'etl',
      name: 'Extract and clean',
      small: 'Checks every row',
      kind: 'job',
      box: box(242, 131, 176, 64),
      about: 'Checks every row, and keeps the bad ones apart with the reason.',
      place: null,
      uses: ['airflow'],
      now: data.stopped
        ? `${counted(data.stopped, 'table')} stopped, and someone has to look`
        : 'Nothing is stopped',
      link: toData,
      isBuilt: true,
    },
    {
      id: 'raw',
      name: 'Clean data',
      small: 'bronze and silver',
      kind: 'store',
      box: drum(440, 128),
      about: 'The data as it arrived, and the same data clean. Every version is kept.',
      place: 'The storage of Nexus, in bronze and silver',
      now: data.tables ? `${data.ready} of ${counted(data.tables, 'table')} ready` : 'No table yet',
      link: toData,
      isBuilt: true,
    },
    ...groupsOf(project, features.tables),
    {
      id: 'store',
      name: 'All features',
      small: 'gold, with versions',
      kind: 'store',
      box: drum(1194, 368),
      about: 'Every feature together. Training reads from here, and so does production.',
      place: 'The storage of Nexus, in gold',
      now: made.length
        ? `${counted(used, 'feature')} in ${counted(made.length, 'table')}`
        : 'No feature yet',
      link: toFlow,
      isBuilt: true,
    },
    {
      id: 'choose',
      name: 'Choose the data',
      small: 'Features and outcome',
      kind: 'job',
      box: box(944, 369, 200, 64),
      about:
        'You choose the features and what the model learns. Nexus divides the records in training, validation and test.',
      place: null,
      uses: ['airflow'],
      now: made.length ? 'Ready to choose' : 'It needs a table of features first',
      link: toFlow,
      isBuilt: true,
    },
    {
      id: 'sets',
      name: 'Training set',
      small: 'training, validation, test',
      kind: 'store',
      box: drum(716, 368),
      about: 'The exact records of a training. It never changes, so the training can be repeated.',
      place: 'The storage of Nexus',
      now: model?.training_set ? `Version ${model.training_set.number}` : 'Not made yet',
      link: model?.training_set
        ? { label: 'Open the training set', to: tablePath(project, model.training_set.table) }
        : toFlow,
      isBuilt: true,
    },
    {
      id: 'train',
      name: 'Train',
      small: 'Trees or neural network',
      kind: 'job',
      box: box(306, 366, 272, 78),
      about:
        'Runs your code in a closed container: no network, no passwords, and it never sees the test records.',
      place: 'A container of its own',
      uses: ['docker', 'xgboost', 'scikitLearn', 'pytorch'],
      now: model ? (model.running ? `${model.running} running now` : 'None running now') : noModel,
      link: toEditor ?? toModels,
      isBuilt: true,
    },
    {
      id: 'track',
      name: 'Trainings',
      small: 'Settings, curves and KPIs',
      kind: 'tool',
      box: box(22, 369, 210, 64),
      about: 'Keeps every training: its settings, its curves, its data and its code.',
      place: 'Nexus and MLflow',
      uses: ['mlflow'],
      now: model ? counted(model.trainings, 'training') : noModel,
      link: toTrainings ?? toModels,
      isBuilt: true,
    },
    {
      id: 'test',
      name: 'Test the candidate',
      small: 'KPIs within the limits',
      kind: 'tool',
      box: box(22, 486, 210, 64),
      about: 'Measures the model on records it never saw. Outside the limits, no version is made.',
      place: 'Nexus',
      now: model ? counted(model.evaluations, 'evaluation') : noModel,
      link: toTrainings ?? toModels,
      isBuilt: true,
    },
    {
      id: 'reg',
      name: 'Model registry',
      small: 'every version',
      kind: 'store',
      box: drum(57, 638),
      about: 'Every version of the model, with its stage: development, production or retired.',
      place: 'Nexus and MLflow',
      uses: ['mlflow'],
      now: model ? counted(model.versions, 'version') : noModel,
      link: toTrainings ?? toModels,
      isBuilt: true,
    },
    {
      id: 'deploy',
      name: 'Approve, deploy',
      small: 'An owner decides',
      kind: 'job',
      box: box(282, 674, 150, 52),
      about: 'An owner of the project looks at the version and puts it in production.',
      place: 'Nexus',
      now: model ? live : noModel,
      link: toProduction ?? toModels,
      isBuilt: true,
    },
    {
      id: 'model',
      name: 'Model in production',
      small: model?.live ? `Version ${model.live}` : 'None yet',
      kind: 'job',
      box: box(544, 676, 220, 64),
      about: 'The version that is used now. The one before it is ready to come back.',
      place: 'Nexus',
      uses: ['docker'],
      now: model ? live : noModel,
      link: toProduction ?? toModels,
      isBuilt: true,
    },
    {
      id: 'same',
      name: 'Read the features',
      small: 'The same as in training',
      kind: 'job',
      box: box(818, 676, 210, 64),
      about:
        'Reads the features of the customers from the same store as the training, so the two never differ.',
      place: 'Nexus',
      now: made.length ? `${counted(made.length, 'table')} to read` : 'No feature yet',
      link: toProduction ?? toFlow,
      isBuilt: true,
    },
    {
      id: 'input',
      name: 'New customers',
      small: 'A new day, or one by one',
      kind: 'source',
      box: box(1090, 676, 248, 64),
      about: 'A new day of customers, or only one that someone asks for.',
      place: 'Outside Nexus',
      now: scoredWords(model),
      link: toProduction ?? toModels,
      isBuilt: true,
    },
    {
      id: 'watch',
      name: 'Monitor',
      small: 'KPIs and changes in data',
      kind: 'tool',
      box: box(250, 742, 182, 54),
      about:
        'Compares the scores with what happened, month by month, and shows how much each feature changed.',
      place: 'Nexus',
      now: 'A person looks and decides. Nexus does not start a training alone.',
      link: toProduction ?? toModels,
      isBuilt: true,
    },
  ];
}

function scoredWords(model: SystemModel | undefined): string {
  const last = model?.last_scoring;
  if (!last) return 'Nobody has been scored here yet';
  if (last.state === 'failed') return 'The last scoring failed';
  if (last.state !== 'finished') return 'Being scored now';
  return `${counted(last.rows ?? 0, 'customer')} scored, with the features of ${last.day}`;
}

/** Each table of features, one under the other: they are made at the same time. */
function groupsOf(project: string, tables: System['features']['tables']): Part[] {
  const shown = tables.slice(0, tables.length > MOST_TABLES ? MOST_TABLES - 1 : MOST_TABLES);
  const about =
    'Calculates its features with only what was known on each day. Tables are made at the same time.';
  const cards: Omit<Part, 'box'>[] = shown.map((table) => ({
    id: `features-${table.key}`,
    name: table.name,
    small: counted(table.features, 'feature'),
    kind: 'job',
    about,
    place: null,
    uses: ['airflow'],
    now: table.version === null ? 'Not made yet' : `Version ${table.version}`,
    link: { label: 'Open the table', to: tablePath(project, table.key) },
    isBuilt: true,
  }));
  const more = tables.length - shown.length;
  if (more || !tables.length) {
    cards.push({
      id: 'features-more',
      name: more ? `${counted(more, 'more table', 'more tables')}` : 'No features yet',
      small: more ? 'Open the data to see all' : 'Make a table in gold',
      kind: 'job',
      about,
      place: null,
      uses: ['airflow'],
      now: more ? counted(tables.length, 'table') : 'No table of features yet',
      link: { label: 'Open the data', to: dataPath(project) },
      isBuilt: true,
    });
  }
  const top = 136 - (cards.length - 1) * 33;
  return cards.map((card, i) => ({ ...card, box: box(752, top + i * 66, 338, 54) }));
}

export type Wire = { id: string; d: string; isDashed?: boolean };

export const WIRES: Wire[] = [
  {
    id: 'slake',
    d: 'M172 76L195 76Q207 76 207 88L207 151Q207 163 219 163L242 163',
    isDashed: true,
  },
  {
    id: 'sdb',
    d: 'M172 134L195 134Q207 134 207 146L207 151Q207 163 219 163L242 163',
    isDashed: true,
  },
  {
    id: 'sother',
    d: 'M172 250L195 250Q207 250 207 238L207 175Q207 163 219 163L242 163',
    isDashed: true,
  },
  { id: 'sfiles', d: 'M172 192L195 192Q207 192 207 180L207 175Q207 163 219 163L242 163' },
  { id: 'etl', d: 'M392 163L474 163' },
  { id: 'raw', d: 'M546 163L714 163' },
  { id: 'feat', d: 'M1126 163L1252 163Q1264 163 1264 175L1264 366' },
  { id: 'store', d: 'M1228 401L1144 401' },
  { id: 'choose', d: 'M944 401L822 401' },
  { id: 'sets', d: 'M750 401L578 401' },
  { id: 'train', d: 'M388 401L232 401' },
  { id: 'new', d: 'M483 433L483 650Q483 662 471 662L163 662' },
  { id: 'ask', d: 'M96 636L96 550' },
  { id: 'pass', d: 'M128 550L128 636' },
  { id: 'reg', d: 'M163 688L282 688' },
  { id: 'dep', d: 'M432 696L544 696' },
  {
    id: 'same',
    d: 'M1264 482L1264 591Q1264 603 1252 603L935 603Q923 603 923 615L923 676',
    isDashed: true,
  },
  { id: 'in', d: 'M1090 708L1028 708' },
  { id: 'feed', d: 'M818 708L764 708' },
  { id: 'watch', d: 'M544 724L504 724Q492 724 492 736L492 757Q492 769 480 769L432 769' },
  { id: 'again', d: 'M250 769L24 769Q12 769 12 757L12 582', isDashed: true },
];

/** `features` is every table between the two bars, whatever their number. */
export type TripStep = { text: string; parts: string[]; wires: string[] };
export type TripName = 'model' | 'day';

export const TRIPS: Record<TripName, { name: string; steps: TripStep[] }> = {
  model: {
    name: 'Make a new model',
    steps: [
      {
        text: 'Someone uploads the files with the data.',
        parts: ['files', 'etl'],
        wires: ['sfiles'],
      },
      { text: 'The data is checked, cleaned and kept.', parts: ['etl', 'raw'], wires: ['etl'] },
      {
        text: 'Each feature is calculated, only with what was known on that day.',
        parts: ['raw', 'features'],
        wires: ['raw'],
      },
      {
        text: 'All the features are kept in the feature store, with a version.',
        parts: ['store'],
        wires: ['feat'],
      },
      {
        text: 'You choose the features. Nexus divides the records in training, validation and test.',
        parts: ['store', 'choose', 'sets'],
        wires: ['store', 'choose'],
      },
      {
        text: 'Your code trains the model: trees or a neural network.',
        parts: ['sets', 'train'],
        wires: ['sets'],
      },
      {
        text: 'Every training is kept, so you can compare them.',
        parts: ['train', 'track'],
        wires: ['train'],
      },
      { text: 'You choose the best one as a candidate.', parts: ['train', 'reg'], wires: ['new'] },
      {
        text: 'It is tested on records it never saw. Within the limits, it becomes a version.',
        parts: ['reg', 'test'],
        wires: ['ask', 'pass'],
      },
      {
        text: 'An owner of the project approves it, and it goes to production.',
        parts: ['reg', 'deploy', 'model'],
        wires: ['reg', 'dep'],
      },
    ],
  },
  day: {
    name: 'A new day in production',
    steps: [
      { text: 'New customers arrive.', parts: ['input', 'same'], wires: ['in'] },
      {
        text: 'Nexus reads their features from the same feature store.',
        parts: ['store', 'same'],
        wires: ['same'],
      },
      {
        text: 'The model in production gives each customer a score.',
        parts: ['same', 'model'],
        wires: ['feed'],
      },
      {
        text: 'Later, Nexus compares the scores with what happened.',
        parts: ['model', 'watch'],
        wires: ['watch'],
      },
      {
        text: 'If the KPIs fall, a person decides to train again.',
        parts: ['watch', 'train'],
        wires: ['again'],
      },
    ],
  },
};

export const isLit = (step: TripStep, part: string) =>
  step.parts.includes(part) || (part.startsWith('features-') && step.parts.includes('features'));

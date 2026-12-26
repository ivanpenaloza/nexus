import { ConfusionMatrices, Curves } from './curves';
import { HistoryCharts } from './history-chart';
import { KpiBars } from './kpi-bars';
import { KpiScatter } from './kpi-scatter';
import { KpiTable } from './kpi-table';
import { LearningCurves } from './learning-curves';
import { RealOrLuck } from './luck';
import { ParallelKpis } from './parallel-kpis';
import { RecipeChart } from './recipe-chart';
import { SettingsCompare } from './settings-compare';

import type { ComponentType } from 'react';
import type { ComparisonChart } from '../api/types';
import type { ChartProps } from './chart-panel';

export type ChartKind = {
  label: string;
  /** What people use it for, in the list of charts to choose from. */
  answers: string;
  /** How to read it, under its title on the page. */
  about?: string;
  /** Whether a new comparison starts with it. */
  isFirst: boolean;
  Component: ComponentType<ChartProps>;
};

/**
 * Every chart of the Compare page, in the order of a new comparison. A new one needs its
 * component, a line here, a drawing in chart-pictures.tsx and its name in ComparisonChart
 * (src/api/types.ts and api/nexus_api/schemas.py).
 */
export const CHART_KINDS: Record<ComparisonChart, ChartKind> = {
  kpis: {
    label: 'KPIs',
    answers: 'See which evaluation is better in each KPI, and by how much.',
    isFirst: true,
    Component: KpiBars,
  },
  luck: {
    label: 'Real or luck',
    answers: 'Know whether a difference is real, or could change with other records.',
    about:
      'It covers the luck in the records. Training the same model again can also move the KPIs a little.',
    isFirst: true,
    Component: RealOrLuck,
  },
  recipe: {
    label: 'Recipe finder',
    answers: 'Find what the good training runs have in common, from settings to KPIs.',
    about:
      'Every line is a training run, from its settings on the left to its KPIs on the right. Drag along an axis to keep only some.',
    isFirst: true,
    Component: RecipeChart,
  },
  curves: {
    label: 'Curves',
    answers: 'Lay the ROC, calibration and score curves on top of each other.',
    about: 'Drag over an area to zoom in; double-click to go back.',
    isFirst: true,
    Component: Curves,
  },
  settings: {
    label: 'Settings',
    answers: 'See what changed in the way each version was trained.',
    about: 'The settings of the training run that made each version.',
    isFirst: true,
    Component: SettingsCompare,
  },
  learning: {
    label: 'Learning curves',
    answers: 'See whether a version stopped too early or learned its records by heart.',
    about:
      'A growing gap between training and validation means that the model was learning its records by heart. Each version kept aside its own records for validation, so compare the shapes, not the heights.',
    isFirst: true,
    Component: LearningCurves,
  },
  history: {
    label: 'History',
    answers: 'Follow a KPI month after month, with its limit.',
    isFirst: true,
    Component: HistoryCharts,
  },
  parallel: {
    label: 'All KPIs at once',
    answers: 'See in one drawing where each evaluation wins and loses.',
    about:
      'Each axis runs from the worst of these evaluations, below, to the best, above. Read the numbers: an axis can cover a very small difference.',
    isFirst: false,
    Component: ParallelKpis,
  },
  scatter: {
    label: 'One KPI against another',
    answers: 'See what you give up in one KPI to gain in another.',
    isFirst: false,
    Component: KpiScatter,
  },
  confusion: {
    label: 'Confusion matrices',
    answers: 'Count the right and wrong answers of each evaluation.',
    isFirst: false,
    Component: ConfusionMatrices,
  },
  table: {
    label: 'Table',
    answers: 'Read every number side by side.',
    about: 'A star marks the best value of each row.',
    isFirst: true,
    Component: KpiTable,
  },
};

export const CHART_LIST = Object.keys(CHART_KINDS) as ComparisonChart[];
export const FIRST_CHARTS = CHART_LIST.filter((kind) => CHART_KINDS[kind].isFirst);

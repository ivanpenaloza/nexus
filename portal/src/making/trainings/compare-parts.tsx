import { useMemo } from 'react';
import { useStyletron } from 'baseui';

import { ChartPanel } from '../../compare/chart-panel';
import { Plot } from '../../charts/plot';
import { DataTable } from '../../components/data-table';
import { formatKpi } from '../../components/format';
import { Loading, Problem } from '../../components/layout';
import { ShareBar } from '../../data/bits';
import { Icon } from './icons';
import { useDetails } from './use-details';
import { learningRateOf, nameOfSetting, otherSettings, sayValue } from './words';

import type { Data } from 'plotly.js-dist-min';
import type { Training } from '../types';
import type { Chosen } from './chosen';

type Coloured = Training & { color: string };

/** The box that puts a training in the charts, with the colour that it has there. */
export function TrainingBox({ training, chosen }: { training: Training; chosen: Chosen }) {
  const [css] = useStyletron();
  const color = chosen.colorOf(training.key);
  const isAble = chosen.canChoose(training);
  return (
    <button
      type="button"
      aria-pressed={color !== undefined}
      aria-label={`Compare ${training.name}`}
      title={isAble ? undefined : 'It has no results, or eight are already compared'}
      disabled={!isAble}
      onClick={() => chosen.toggle(training.key)}
      className={css({
        display: 'inline-flex',
        padding: '10px',
        margin: '-10px',
        border: 0,
        backgroundColor: 'transparent',
        cursor: isAble ? 'pointer' : 'default',
        opacity: isAble ? 1 : 0.4,
        ':focus-visible': { outline: '3px solid #0B5CAD', borderRadius: '8px' },
      })}
    >
      <span
        className={css({
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxSizing: 'border-box',
          width: '22px',
          height: '22px',
          borderRadius: '6px',
          color: '#FFFFFF',
        })}
        style={{
          border: `2px solid ${color ?? '#6B8C97'}`,
          backgroundColor: color ?? '#FFFFFF',
        }}
      >
        {color && <Icon name="check" size={14} />}
      </span>
    </button>
  );
}

/** How the AUC moved on validation data, one line for each training. */
export function ChosenCurves(props: { project: string; model: string; trainings: Coloured[] }) {
  const { project, model, trainings } = props;
  const answers = useDetails(
    project,
    model,
    trainings.map((t) => t.key)
  );
  const lines = trainings.map((training, i) => ({
    ...training,
    points: answers[i]?.data?.points ?? [],
  }));
  // The answers are new objects on every draw; this says whether anything changed.
  const content = lines.map((l) => `${l.key}|${l.color}|${l.points.length}`).join();
  const data = useMemo<Data[]>(
    () =>
      lines
        .filter((line) => line.points.length)
        .map(({ name, color, points }) => ({
          type: 'scatter',
          mode: 'lines',
          name,
          x: points.map((p) => p.step),
          y: points.map((p) => p.val_auc),
          line: { color, width: 2 },
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content]
  );
  const failed = answers.find((answer) => answer.error && !answer.data);
  return (
    <ChartPanel title="AUC in each round, validation data">
      {failed ? <Problem error={failed.error} /> : null}
      {answers.some((answer) => answer.isPending) && !data.length ? (
        <Loading />
      ) : (
        <Plot
          label="AUC in each round, validation data"
          data={data}
          xTitle="Rounds or epochs"
          yTitle="AUC"
          yFormat=".0%"
          hasLegend
          hover="x unified"
        />
      )}
    </ChartPanel>
  );
}

const STEP = 0.05;

/** Where the bars begin: close enough to see the differences, and always said beside them. */
export function startOfBars(values: number[]): number {
  const least = Math.min(...values);
  return Math.max(0, Math.floor((least - 0.01) / STEP) * STEP);
}

export function AucBars({ trainings }: { trainings: Coloured[] }) {
  const [css] = useStyletron();
  const measured = trainings.filter((t) => t.validation.auc !== undefined);
  if (!measured.length) return null;
  const values = measured.map((t) => t.validation.auc);
  const start = startOfBars(values);
  const room = Math.max(...values) - start || 1;
  return (
    <ChartPanel title="AUC, validation data">
      <ul
        className={css({ display: 'grid', gap: '14px', margin: 0, padding: 0, listStyle: 'none' })}
      >
        {measured.map((training) => (
          <li key={training.key}>
            <span
              className={css({
                display: 'flex',
                justifyContent: 'space-between',
                paddingBottom: '4px',
              })}
            >
              <span>{training.name}</span>
              <strong>{formatKpi(training.validation.auc, 'ratio')}</strong>
            </span>
            <ShareBar share={(training.validation.auc - start) / room} color={training.color} />
          </li>
        ))}
      </ul>
      <p className={css({ margin: '14px 0 0', fontSize: '13px', color: '#56707A' })}>
        The bars start at {formatKpi(start, 'ratio')}.
      </p>
    </ChartPanel>
  );
}

/** The settings that are not the same in all of them. */
export function ChosenSettings({ trainings }: { trainings: Coloured[] }) {
  if (!trainings.length) return null;
  const names = otherSettings([...new Set(trainings.flatMap((t) => Object.keys(t.settings)))]);
  const isDifferent = (name: string) =>
    trainings.length === 1 || new Set(trainings.map((t) => t.settings[name])).size > 1;
  const rows: { name: string; valueOf: (training: Training) => string }[] = [
    { name: 'Model', valueOf: (t) => t.kind },
    { name: 'Learning rate', valueOf: (t) => sayValue(learningRateOf(t)) },
    ...names.filter(isDifferent).map((name) => ({
      name: nameOfSetting(name),
      valueOf: (t: Training) => sayValue(t.settings[name]),
    })),
  ];
  return (
    <ChartPanel title="Settings" about="Only those that are not the same in all of them.">
      <DataTable
        caption="Settings of the trainings"
        columns={[
          { header: 'Setting', cell: (row) => row.name },
          ...trainings.map((training) => ({
            header: training.name,
            cell: (row: (typeof rows)[number]) => row.valueOf(training),
          })),
        ]}
        rows={rows}
        rowKey={(row) => row.name}
      />
    </ChartPanel>
  );
}

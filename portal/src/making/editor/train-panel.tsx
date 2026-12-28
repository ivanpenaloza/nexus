import { useMemo } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { Plot } from '../../charts/plot';
import { formatKpi } from '../../components/format';
import { Problem } from '../../components/layout';
import { ShareBar } from '../../data/bits';
import { MarkedWord } from '../../pipelines/marks';
import { lasted } from '../../pipelines/time';
import { REFERENCE_LINE, SERIES } from '../../theme/chart-colors';
import { isMoving, useStopTraining } from '../hooks';
import { LongFacts } from '../trainings/long';
import { stateOf } from '../trainings/words';
import { PanelCard, StepList, Tile, Tiles } from './panel-parts';

import type { Data } from 'plotly.js-dist-min';
import type { CodeCheck, TrainingDetail } from '../types';

const checkState = (state: CodeCheck['state']) => (state === 'passed' ? 'done' : state);

/** One training, while it learns and afterwards. */
export function TrainPanel(props: {
  project: string;
  model: string;
  training: TrainingDetail;
  canEdit: boolean;
  onCompare: () => void;
  onMakeVersion: () => void;
}) {
  const [css, theme] = useStyletron();
  const { training, canEdit } = props;
  const stop = useStopTraining(props.project, props.model);
  const { points, unit } = training;
  const last = points.at(-1);
  const isGoing = isMoving(training);
  const state = stateOf(training);
  // It can stop before the most rounds, when it no longer improves.
  const share =
    training.state === 'finished' ? 1 : (last?.step ?? 0) / Math.max(training.most_steps ?? 0, 1);

  const count = points.length;
  const data = useMemo<Data[]>(() => {
    const line = (name: string, key: 'val_auc' | 'train_auc', color: string): Data => ({
      type: 'scatter',
      mode: 'lines',
      name,
      x: points.map((p) => p.step),
      y: points.map((p) => p[key]),
      line: { color, width: 2 },
    });
    return [
      line('Training data', 'train_auc', REFERENCE_LINE),
      line('Validation data', 'val_auc', SERIES[0]),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [training.key, count]);

  const auc = (values: Record<string, number>, now: number | undefined) =>
    values.auc ?? now ?? null;

  return (
    <>
      <PanelCard>
        <div
          className={css({ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' })}
        >
          <h2 className={css({ ...theme.typography.LabelLarge, fontWeight: 700, margin: 0 })}>
            {training.name}
          </h2>
          <MarkedWord name={state.mark} word={state.word} />
          <span className={css({ marginLeft: 'auto', color: '#3D5C65' })}>
            {last
              ? `${unit} ${last.step}`
              : training.seconds !== null
                ? lasted(training.seconds)
                : ''}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share * 100)}
        >
          <ShareBar share={share} color={SERIES[0]} />
        </div>
        <p className={css({ margin: '10px 0 0', fontSize: '14px', color: '#56707A' })}>
          {training.what}
          {training.best_step !== null && `. Best: ${unit.toLowerCase()} ${training.best_step}`}
        </p>
        <div className={css({ marginTop: '4px', ':empty': { display: 'none' } })}>
          <LongFacts training={training} />
        </div>
        {training.problem && (
          <p role="alert" className={css({ margin: '10px 0 0', color: '#8A0031' })}>
            {training.problem}
          </p>
        )}
        {isGoing && canEdit && (
          <div className={css({ marginTop: '12px' })}>
            <Button
              kind="secondary"
              size="compact"
              isLoading={stop.isPending}
              onClick={() => stop.mutate({ training: training.key })}
            >
              Stop
            </Button>
          </div>
        )}
        {stop.error ? <Problem error={stop.error} /> : null}
      </PanelCard>
      {/* A machine takes minutes to turn on: until then there is nothing to draw. */}
      {(count > 0 || (isGoing && !training.waits_for)) && (
        <PanelCard title={`AUC in each ${unit.toLowerCase()}`}>
          <Plot
            label={`AUC in each ${unit.toLowerCase()}, on validation and training data`}
            data={data}
            xTitle={unit}
            yTitle="AUC"
            yFormat=".0%"
            hasLegend
            hover="x unified"
          />
        </PanelCard>
      )}
      <Tiles>
        <Tile name="AUC, validation data" value={sayAuc(auc(training.validation, last?.val_auc))} />
        <Tile name="AUC, training data" value={sayAuc(auc(training.training, last?.train_auc))} />
      </Tiles>
      {training.checks.length > 0 && (
        <PanelCard title="Checks of the code">
          <StepList steps={training.checks.map((c) => ({ ...c, state: checkState(c.state) }))} />
        </PanelCard>
      )}
      {training.state === 'finished' && (
        <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}>
          <Button kind="secondary" onClick={props.onCompare}>
            Compare
          </Button>
          {canEdit && training.version === null && training.no_version === null && (
            <Button onClick={props.onMakeVersion}>Make a version</Button>
          )}
        </div>
      )}
    </>
  );
}

const sayAuc = (value: number | null) => (value === null ? 'None yet' : formatKpi(value, 'ratio'));

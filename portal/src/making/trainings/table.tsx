import { useStyletron } from 'baseui';

import { DataTable } from '../../components/data-table';
import { formatKpi } from '../../components/format';
import { Quiet } from '../../data/bits';
import { MarkedWord } from '../../pipelines/marks';
import { isMoving } from '../hooks';
import { TrainingBox } from './compare-parts';
import { Badge } from './controls';
import { LongFacts } from './long';
import {
  isNew,
  learningRateOf,
  nameOfSetting,
  otherSettings,
  sayValue,
  stateOf,
  whenOf,
} from './words';

import type { ReactNode } from 'react';
import type { Column } from '../../components/data-table';
import type { Training } from '../types';
import type { Chosen } from './chosen';

/** More settings than these are left for the comparison under the table. */
const MOST_SETTINGS = 4;
/** Already said in the column of the model: "Trees, depth 3". */
const IN_MODEL = ['max_depth', 'layers'];

export function TrainingsTable(props: {
  trainings: Training[];
  settings: string[];
  chosen: Chosen;
  /** Beside the code of the editor: only what fits there. */
  isSmall?: boolean;
  /** Buttons at the end of each row. */
  actions?: (training: Training) => ReactNode;
}) {
  const [css] = useStyletron();
  const { chosen, isSmall, actions } = props;
  // Those of MLflow were measured on other records, so the best is one of the editor.
  const mine = props.trainings.filter((t) => t.source === 'editor');
  const best = Math.max(...mine.map((t) => t.validation.auc ?? 0));
  const columns: Column<Training>[] = [
    { header: ' ', narrow: true, cell: (t) => <TrainingBox training={t} chosen={chosen} /> },
    {
      header: 'Training',
      cell: (t) => (
        <span
          className={css({
            display: 'inline-flex',
            flexWrap: 'wrap',
            gap: '6px',
            alignItems: 'center',
          })}
        >
          <strong>{t.name}</strong>
          {t.source === 'record' && <Quiet>From MLflow</Quiet>}
          {isNew(t) && <Badge>New</Badge>}
          {t.version !== null && <Badge>Version {t.version}</Badge>}
          {t.state !== 'finished' && (
            <span title={t.problem ?? undefined}>
              <MarkedWord name={stateOf(t).mark} word={stateOf(t).word} />
            </span>
          )}
          <LongFacts training={t} minWidth={isSmall ? undefined : 200} />
        </span>
      ),
    },
    {
      header: 'Model',
      narrow: !isSmall,
      cell: (t) =>
        isSmall ? (
          <span className={css({ display: 'grid' })}>
            {t.kind}
            {learningRateOf(t) !== undefined && (
              <Quiet>Learning rate {sayValue(learningRateOf(t))}</Quiet>
            )}
          </span>
        ) : (
          t.what
        ),
    },
    ...(isSmall
      ? []
      : [{ header: 'When', narrow: true, cell: (t: Training) => whenOf(t.started_at) }]),
    {
      header: 'AUC',
      align: 'right',
      narrow: true,
      cell: (t) => (
        <span
          title={
            t.source === 'editor' && t.validation.auc === best
              ? 'The best on validation data'
              : undefined
          }
          className={css({ fontWeight: 700 })}
        >
          {t.validation.auc === undefined
            ? isMoving(t)
              ? '…'
              : '—'
            : formatKpi(t.validation.auc, 'ratio')}
        </span>
      ),
    },
    ...(isSmall
      ? []
      : [
          {
            header: 'Log loss',
            align: 'right' as const,
            narrow: true,
            cell: (t: Training) => t.validation.logloss?.toFixed(3) ?? '—',
          },
        ]),
    ...(isSmall
      ? []
      : [
          {
            header: 'Learning rate',
            align: 'right' as const,
            narrow: true,
            cell: (t: Training) =>
              learningRateOf(t) === undefined ? '—' : sayValue(learningRateOf(t)),
          },
        ]),
    ...(isSmall
      ? []
      : otherSettings(props.settings.filter((name) => !IN_MODEL.includes(name))).slice(
          0,
          MOST_SETTINGS
        )
    ).map((name) => ({
      header: nameOfSetting(name),
      align: 'right' as const,
      cell: (t: Training) => (t.settings[name] === undefined ? '—' : sayValue(t.settings[name])),
    })),
    ...(actions ? [{ header: 'Actions', narrow: true, screenOnly: true, cell: actions }] : []),
  ];
  return (
    <DataTable
      caption="Trainings of this model"
      columns={columns}
      rows={props.trainings}
      rowKey={(t) => t.key}
    />
  );
}

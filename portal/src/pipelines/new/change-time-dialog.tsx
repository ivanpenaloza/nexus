import { useState } from 'react';
import { useStyletron } from 'baseui';

import { FormDialog } from '../../components/form-dialog';
import { isUnfinished, useChangeSchedule, useScheduleCheck } from '../hooks';
import { INK } from '../parts';
import { NextTimes } from './next-times';
import { checkChoice, choiceOf } from './schedule-choice';
import { ScheduleFields } from './schedule-fields';

import type { Pipeline } from '../types';

/** Changes when a pipeline runs and until when it may take. */
export function ChangeTimeDialog({
  pipeline,
  onClose,
}: {
  pipeline: Pipeline;
  onClose: () => void;
}) {
  const [css] = useStyletron();
  const change = useChangeSchedule();
  const [choice, setChoice] = useState(() => choiceOf(pipeline.schedule, pipeline.finish_by));
  const [hadCron] = useState(choice.repeat === 'cron');
  const checked = checkChoice(choice, pipeline.usual_seconds);
  const check = useScheduleCheck(checked.schedule);
  const { schedule, finish_by } = checked;
  const isChanged = schedule !== pipeline.schedule || finish_by !== pipeline.finish_by;
  const isKnown = schedule === null || Boolean(check.data?.next_runs.length && !check.error);
  const isGoing = pipeline.recent.some((run) => isUnfinished(run.state));

  const save = () =>
    change.mutate(
      { project: pipeline.project, pipeline: pipeline.key, schedule, finish_by },
      { onSuccess: onClose }
    );

  return (
    <FormDialog
      title="Change time"
      submitLabel="Change time"
      isSaving={change.isPending}
      error={change.error}
      canSubmit={checked.isRight && isChanged && isKnown}
      onSubmit={save}
      onClose={onClose}
    >
      <p className={css({ margin: '0 0 16px', color: INK.soft })}>
        <strong className={css({ color: INK.strong })}>{pipeline.name}</strong>
        <br />
        Now: {pipeline.schedule_text}
        {pipeline.finish_by && `, done by ${pipeline.finish_by}`}.
      </p>
      <ScheduleFields choice={choice} checked={checked} withCron={hadCron} onChange={setChoice} />
      {schedule && <NextTimes schedule={schedule} check={check} pipeline={pipeline} />}
      <p className={css({ margin: 0, fontSize: '14px', lineHeight: '20px', color: INK.soft })}>
        This makes version {pipeline.version + 1} of the pipeline, with the same blocks.
        {isGoing && ' The run that is going ends as it was.'}
        {pipeline.wanted === 'paused' && ' It stays paused until you turn it on.'}
      </p>
    </FormDialog>
  );
}

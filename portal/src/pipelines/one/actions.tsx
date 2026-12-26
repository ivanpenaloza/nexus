import { blockPath, controlPath } from '../paths';
import { ActionLink } from './ui';

import type { ControlChoice } from '../paths';
import type { PipelineDetail, RunBlock } from '../types';
import type { ChosenRun } from './chosen-run';

/** Why Airflow cannot be asked for something now, or nothing. */
function whyNot({ engine }: PipelineDetail): string | undefined {
  if (engine.state === 'off') return 'This installation has no Airflow.';
  if (engine.state === 'down') return 'Airflow is not answering.';
  return undefined;
}

/**
 * What a person can do with a run, or with one of its blocks. Each action opens in the screen to
 * start, stop or repeat, where its effect is explained before it happens.
 */
export function Actions(props: { pipeline: PipelineDetail; chosen: ChosenRun; block?: RunBlock }) {
  const { pipeline, chosen, block } = props;
  const { run, detail } = chosen;
  const isOpen = Boolean(detail) && pipeline.role !== 'viewer';
  const can = isOpen ? detail?.can : undefined;
  const go = (action: ControlChoice['do']) =>
    controlPath(pipeline.project, pipeline.key, {
      run: run.number,
      block: block?.id,
      do: action,
    });
  // A run that Airflow no longer has can only be repeated whole.
  const canRepeat = block
    ? can?.again && ['succeeded', 'failed', 'stopped'].includes(block.state)
    : can?.again || can?.again_as_new;
  const why = whyNot(pipeline);
  return (
    <>
      {block && (
        <ActionLink isSmall to={blockPath(pipeline.project, pipeline.key, run.number, block.id)}>
          Open block
        </ActionLink>
      )}
      {can?.stop && !block && (
        <ActionLink isSmall to={go('stop')} why={why}>
          Stop run
        </ActionLink>
      )}
      {canRepeat && (
        <ActionLink isSmall to={go('again')} why={why}>
          Run again
        </ActionLink>
      )}
      {can?.mark && (
        <ActionLink isSmall to={go('mark')} why={why}>
          Mark as
        </ActionLink>
      )}
    </>
  );
}

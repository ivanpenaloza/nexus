import { useStyletron } from 'baseui';

import { useSetWanted } from '../hooks';
import { Mark } from '../marks';
import { EngineNotice, INK } from '../parts';

import type { ReactNode } from 'react';
import type { MarkName } from '../marks';
import type { PipelineDetail } from '../types';

function Notice(props: { mark?: MarkName; tone: 'amber' | 'calm' | 'red'; children: ReactNode }) {
  const [css] = useStyletron();
  const [surface, ink] = {
    amber: ['#FDF3DC', '#6B4700'],
    calm: ['#E3EDF0', INK.strong],
    red: ['#FCE8EE', '#8A0031'],
  }[props.tone];
  return (
    <div
      role="status"
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '6px 10px',
        padding: '12px 16px',
        marginBottom: '16px',
        borderRadius: '14px',
        fontSize: '15px',
        lineHeight: '22px',
        backgroundColor: surface,
        color: ink,
      })}
    >
      {props.mark && <Mark name={props.mark} />}
      {props.children}
    </div>
  );
}

function TextButton(props: { onClick: () => void; isBusy: boolean; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <button
      type="button"
      disabled={props.isBusy}
      onClick={props.onClick}
      className={css({
        border: 0,
        padding: '4px 6px',
        backgroundColor: 'transparent',
        fontFamily: 'inherit',
        fontSize: '15px',
        fontWeight: 700,
        color: 'inherit',
        textDecoration: 'underline',
        textUnderlineOffset: '3px',
        cursor: 'pointer',
      })}
    >
      {props.children}
    </button>
  );
}

/** What someone must know before reading the rest: nothing when all is well. */
export function Notices({ pipeline }: { pipeline: PipelineDetail }) {
  const set = useSetWanted();
  const change = (wanted: 'on' | 'paused') =>
    set.mutate({ project: pipeline.project, pipeline: pipeline.key, wanted });
  const last = pipeline.last_run;
  const isGoing = last?.state === 'running' || last?.state === 'queued';
  const isViewer = pipeline.role === 'viewer';
  return (
    <>
      <EngineNotice engine={pipeline.engine} />
      {pipeline.ready === 'waiting' && pipeline.engine.state !== 'off' && (
        <Notice mark="waiting" tone="calm">
          Airflow is reading this pipeline for the first time. It can run in a moment.
        </Notice>
      )}
      {pipeline.ready === 'error' && (
        <Notice mark="failed" tone="red">
          Airflow could not read this pipeline. {pipeline.ready_problem}
        </Notice>
      )}
      {pipeline.wanted === 'pausing' && last && (
        <Notice mark="retrying" tone="amber">
          <span>It pauses when run {last.number} ends. No new run starts.</span>
          {!isViewer && (
            <>
              <TextButton isBusy={set.isPending} onClick={() => change('paused')}>
                Pause now
              </TextButton>
              <TextButton isBusy={set.isPending} onClick={() => change('on')}>
                Keep it on
              </TextButton>
            </>
          )}
          {set.error && <span role="alert">{set.error.message}</span>}
        </Notice>
      )}
      {pipeline.wanted === 'paused' && last && isGoing && (
        <Notice tone="calm">
          The block that is running ends. Then run {last.number} waits until someone turns the
          pipeline on.
        </Notice>
      )}
      {isViewer && (
        <Notice tone="calm">
          You can look at everything here. Editors and owners can start, stop and pause.
        </Notice>
      )}
    </>
  );
}

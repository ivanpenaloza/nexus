import { useStyletron } from 'baseui';

import { useSetWanted } from '../hooks';
import { canEdit, goingRun } from './words';
import { focusRing, LINK, NARROW } from './styles';
import { Link } from 'react-router-dom';

import type { Pipeline } from '../types';
import type { ReactNode } from 'react';

const AMBER = '#6B4700';

/** What a person should know about a pipeline now, under its card. */
export function Notes({ pipeline }: { pipeline: Pipeline }) {
  const { ready, ready_problem, wanted, needs_person, last_run } = pipeline;
  return (
    <>
      {ready === 'error' && (
        <Note>
          Airflow cannot read this pipeline, so it cannot start. {ready_problem} <EngineLink />
        </Note>
      )}
      {ready === 'waiting' && (
        <Note>Airflow is still reading this pipeline. It can run in a few seconds.</Note>
      )}
      {wanted === 'pausing' && <PausingNote pipeline={pipeline} />}
      {needs_person && last_run?.state !== 'failed' && ready !== 'error' && (
        <Note>{needs_person}</Note>
      )}
    </>
  );
}

function EngineLink() {
  const [css] = useStyletron();
  return (
    <Link to="/engine" className={css({ ...LINK, color: AMBER })}>
      Open the engine
    </Link>
  );
}

function PausingNote({ pipeline }: { pipeline: Pipeline }) {
  const set = useSetWanted();
  const run = goingRun(pipeline);
  const choose = (wanted: 'on' | 'paused') => () =>
    set.mutate({ project: pipeline.project, pipeline: pipeline.key, wanted });
  return (
    <Note>
      {run ? `Pausing when run ${run.number} ends.` : 'Pausing.'} No new run starts.
      {canEdit(pipeline) && (
        <>
          <NoteButton onClick={choose('paused')}>Pause now</NoteButton>
          <NoteButton onClick={choose('on')}>Keep it on</NoteButton>
        </>
      )}
      {set.error && <span role="alert">{set.error.message}</span>}
    </Note>
  );
}

function Note({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        padding: '8px 18px 8px 86px',
        backgroundColor: '#FDF3DC',
        color: AMBER,
        fontSize: '14px',
        lineHeight: '20px',
        fontWeight: 600,
        overflowWrap: 'anywhere',
        [NARROW]: { paddingLeft: '14px', paddingRight: '14px' },
      })}
    >
      {children}
    </div>
  );
}

function NoteButton(props: { onClick: () => void; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={css({
        marginLeft: '12px',
        padding: '4px 0',
        border: 0,
        backgroundColor: 'transparent',
        color: AMBER,
        fontFamily: 'inherit',
        fontSize: '14px',
        fontWeight: 600,
        textDecoration: 'underline',
        cursor: 'pointer',
        ':focus-visible': focusRing,
      })}
    >
      {props.children}
    </button>
  );
}

import { useId, useState } from 'react';

import { useMarkAs, useRunAgain, useSetWanted, useStopRun } from '../hooks';
import { RUN_WORDS } from '../marks';
import { INK, Question, Segments } from '../parts';
import { dayAndClock, lasted, shortDay } from '../time';
import { canSkip, planAgain, planMark, planStop } from './changes';
import { About, PlanTable, Points, TextInput } from './dialog-parts';
import { CHECK, Labelled, Note } from './ui';
import { lowerFirst, plural } from './words';

import type { PipelineDetail, RunBlock, RunDetail } from '../types';
import type { MarkState } from './changes';

type Props = {
  detail: PipelineDetail;
  run: RunDetail;
  /** The block that was chosen; undefined for the whole run. */
  block?: string;
  onClose: () => void;
  /** Says what was done; `run` is another one when a new run was made. */
  onDone: (text: string, run: number) => void;
};

const of = ({ detail, run }: Props) => ({
  project: detail.project,
  pipeline: detail.key,
  run: run.number,
});

/** Airflow has no stop: Nexus marks the run as failed there, and says so. */
export function StopDialog(props: Props) {
  const { detail, run } = props;
  const stop = useStopRun();
  const pause = useSetWanted();
  const [alsoPauses, setAlsoPauses] = useState(false);
  const canPause = detail.wanted === 'on' && detail.schedule !== null;
  const [next] = detail.next_runs;
  const endIt = () =>
    stop.mutate(of(props), {
      onSuccess: () => props.onDone(`Run ${run.number} stops`, run.number),
    });
  const handleConfirm = () =>
    alsoPauses ? pause.mutate({ ...of(props), wanted: 'paused' }, { onSuccess: endIt }) : endIt();
  return (
    <Question
      title={`Stop run ${run.number}?`}
      confirm={`Stop run ${run.number}`}
      isSaving={stop.isPending || pause.isPending}
      error={stop.error ?? pause.error}
      onConfirm={handleConfirm}
      onClose={props.onClose}
    >
      <About {...props} inAirflow="Mark Dag Run as Failed" />
      <PlanTable plan={planStop(run)} first="Block" />
      {canPause && (
        <label style={{ display: 'flex', gap: 9, padding: '12px 0 4px', fontSize: 15 }}>
          <input
            type="checkbox"
            checked={alsoPauses}
            onChange={(event) => setAlsoPauses(event.target.checked)}
            style={CHECK}
          />
          <span>
            Also pause the pipeline.{' '}
            <span style={{ color: INK.soft }}>
              {alsoPauses || !next
                ? 'No new run starts until someone turns it on.'
                : `If not, the next run is ${lowerFirst(dayAndClock(next, Date.now(), detail.timezone))}.`}
            </span>
          </span>
        </label>
      )}
      <Points
        texts={[
          'Airflow has no stop button. Nexus marks the run as failed there, and Airflow then tells the block to end.',
          'It is not instant. The block hears it at its next check-in, usually within seconds.',
          'Nexus shows Stopped. Airflow shows Failed.',
          ...(detail.mode === 'trial' ? ['A stopped run does not count for the trial.'] : []),
        ]}
      />
    </Question>
  );
}

const againWords = (blocks: number) =>
  blocks ? `Run ${plural(blocks, 'block')} again` : 'Run again';

/** Clear, in Airflow. When Airflow no longer has the run, it makes a new one for the same day. */
export function AgainDialog(props: Props) {
  const { detail, run } = props;
  const again = useRunAgain();
  const [block, setBlock] = useState(props.block);
  const [note, setNote] = useState('');
  const isNew = !run.can.again;
  const plan = planAgain(run, detail.connections, block);
  const usual = detail.usual_seconds;
  const count = plan.rows.filter(({ after }) => after.tone === 'changed').length;
  const handleConfirm = () =>
    again.mutate(
      { ...of(props), block: isNew ? undefined : block, note: note.trim() },
      {
        onSuccess: (made) =>
          props.onDone(
            made.number === run.number
              ? `Run ${run.number} goes on again`
              : `Run ${made.number} was made for ${shortDay(made.as_of)}`,
            made.number
          ),
      }
    );
  return (
    <Question
      title={isNew ? `Run ${shortDay(run.as_of)} again?` : `Run ${run.number}: run it again`}
      confirm={isNew ? 'Make a new run' : againWords(count)}
      isSaving={again.isPending}
      error={again.error}
      canConfirm={isNew || !plan.problem}
      onConfirm={handleConfirm}
      onClose={props.onClose}
    >
      {isNew ? (
        <>
          <About {...props} inAirflow="Trigger" />
          <Note tone="info">
            <strong>This makes a new run.</strong> Airflow does not have run {run.number}, so its
            blocks cannot be tried again. A new run starts for the same day, with all the blocks.
            Run {run.number} stays as it is.
          </Note>
        </>
      ) : (
        <>
          <About {...props} inAirflow="Clear" />
          <PlanTable
            plan={plan}
            first="Run again from"
            chosen={block}
            wholeRun="The whole run"
            onChoose={setBlock}
          />
        </>
      )}
      <Points
        texts={[
          ...(detail.wanted === 'paused'
            ? ['The pipeline is paused, so it waits until someone turns it on.']
            : []),
          ...(usual !== null && (isNew || count === run.blocks.length)
            ? [`It usually takes ${lasted(usual)}.`]
            : []),
          isNew
            ? 'A run that a person starts does not count for a trial.'
            : 'Earlier tries and their logs are kept. Each block gets its tries again.',
        ]}
      />
      <Labelled
        label={
          <>
            Note <span style={{ fontWeight: 400, color: INK.soft }}>(optional)</span>
          </>
        }
      >
        <TextInput value={note} placeholder="What changed since the last try" onChange={setNote} />
      </Labelled>
    </Question>
  );
}

const MARK_WORDS: Record<MarkState, string> = {
  succeeded: 'Finished',
  failed: 'Failed',
  skipped: 'Skipped',
};

/** What a mark most likely is for, before anybody chooses. */
function likelyMark(run: RunDetail, block: RunBlock | undefined): MarkState {
  if (!block) return run.state === 'succeeded' ? 'failed' : 'succeeded';
  if (canSkip(block)) return 'skipped';
  return block.state === 'succeeded' ? 'failed' : 'succeeded';
}

/** Changes the record, not the work, so it needs a reason. */
export function MarkDialog(props: Props) {
  const { detail, run } = props;
  const mark = useMarkAs();
  const needs = useId();
  const [id, setId] = useState(props.block);
  const block = run.blocks.find((one) => one.id === id);
  const [chosen, setChosen] = useState(() => likelyMark(run, block));
  const [reason, setReason] = useState('');
  const states: MarkState[] =
    block && canSkip(block) ? ['succeeded', 'failed', 'skipped'] : ['succeeded', 'failed'];
  const as = states.includes(chosen) ? chosen : likelyMark(run, block);
  const plan = planMark(run, detail.connections, as, id);
  const what = block?.title ?? `Run ${run.number}`;
  const handleConfirm = () =>
    mark.mutate(
      { ...of(props), block: id, state: as, reason: reason.trim() },
      {
        onSuccess: () =>
          props.onDone(`${what} is marked as ${lowerFirst(MARK_WORDS[as])}`, run.number),
      }
    );
  return (
    <Question
      title={`Run ${run.number}: mark it, or one of its blocks`}
      confirm={`Mark as ${lowerFirst(MARK_WORDS[as])}`}
      isSaving={mark.isPending}
      error={mark.error}
      canConfirm={!plan.problem && reason.trim() !== ''}
      onConfirm={handleConfirm}
      onClose={props.onClose}
    >
      <About {...props} inAirflow="Mark as" />
      <div style={{ paddingBottom: 12 }}>
        <Segments
          label="Mark as"
          options={states.map((state) => ({ id: state, label: MARK_WORDS[state] }))}
          value={as}
          onChange={setChosen}
        />
      </div>
      <PlanTable
        plan={plan}
        first="What to mark"
        chosen={id}
        wholeRun="The whole run"
        wholeRunNow={RUN_WORDS[run.state]}
        onChoose={(next) => {
          setId(next);
          setChosen(
            likelyMark(
              run,
              run.blocks.find((one) => one.id === next)
            )
          );
        }}
      />
      <Points
        texts={[
          'A mark changes the record, not the work. Earlier logs are kept.',
          ...(detail.mode === 'trial' ? ['A marked run does not count for the trial.'] : []),
          ...(as === 'succeeded' ? ['To get real results, use Run again.'] : []),
        ]}
      />
      <Labelled
        label={
          <>
            Reason{' '}
            <span style={{ fontWeight: 400, color: INK.soft }}>
              (needed, everyone in the project sees it)
            </span>
          </>
        }
      >
        <TextInput
          value={reason}
          placeholder="Why the record is wrong"
          describedBy={needs}
          onChange={setReason}
        />
      </Labelled>
      <p id={needs} style={{ minHeight: 20, margin: '6px 0 0', fontSize: 14, color: INK.soft }}>
        {plan.problem || reason.trim() ? '' : 'Write a reason first.'}
      </p>
    </Question>
  );
}

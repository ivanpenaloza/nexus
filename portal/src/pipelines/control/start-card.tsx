import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { Problem } from '../../components/layout';
import { isAboutData } from '../about-data';
import {
  useNow,
  usePastJobs,
  usePastPreview,
  useRunPastDays,
  useSetWanted,
  useStartRun,
} from '../hooks';
import { Card, INK, LINE } from '../parts';
import { chosenPath } from '../paths';
import { addDays, dayOf } from '../time';
import { MOST_DAYS, PastDaysFields, rangeProblem } from './past-days';
import { PauseChoice } from './pause-choice';
import { changesOf, firstProblem, groupsOf, toSend } from './settings';
import { SettingsForm } from './settings-form';
import { DayField, ModeChoice, Started, Title, Trigger } from './start-parts';
import { FieldError, INPUT, Labelled, NARROW, TextButton } from './ui';
import { WillHappen } from './will-happen';
import { plural } from './words';

import type { ControlChoice } from '../paths';
import type { PastDays, PipelineDetail, RunBrief } from '../types';
import type { Typed } from './settings';
import type { Mode } from './start-parts';

type Props = {
  detail: PipelineDetail;
  runs: RunBrief[];
  choice: ControlChoice;
  /** A run was made; the card below shows it. */
  onStarted: (run: number) => void;
};

function firstPastDays({ detail, choice }: Props, today: string): PastDays {
  const monthAgo = addDays(today, 1 - MOST_DAYS);
  const start = detail.first_day && detail.first_day > monthAgo ? detail.first_day : monthAgo;
  const last = choice.last ?? today;
  return { first: choice.first ?? (start > last ? last : start), last, which: 'empty' };
}

/** The form that starts one run or many past days, and what will happen beside it. */
export function StartCard(props: Props) {
  // A new key empties the form after a start.
  const [round, setRound] = useState(0);
  return <StartForm key={round} {...props} onAnother={() => setRound(round + 1)} />;
}

function StartForm(props: Props & { onAnother: () => void }) {
  const [css] = useStyletron();
  const { detail, runs, choice } = props;
  const now = useNow(true);
  const today = dayOf(now, detail.timezone);
  const of = { project: detail.project, pipeline: detail.key };

  // What a table is made from decides its runs, so there are no past days to ask for.
  const isByData = isAboutData(detail.blocks);
  const [mode, setMode] = useState<Mode>(choice.do === 'past' && !isByData ? 'past' : 'one');
  const [day, setDay] = useState(today);
  const [typed, setTyped] = useState<Typed>({});
  const [jsonProblem, setJsonProblem] = useState<string>();
  const [note, setNote] = useState('');
  const [turnsOn, setTurnsOn] = useState(true);
  const [days, setDays] = useState(() => firstPastDays(props, today));

  const isRangeGood = rangeProblem(days, today) === undefined;
  const preview = usePastPreview(
    of.project,
    of.pipeline,
    mode === 'past' && isRangeGood ? days : undefined
  );
  const pastJobs = usePastJobs();
  const jobs = (pastJobs.data ?? []).filter(
    (job) => job.project === of.project && job.pipeline === of.pipeline && job.state === 'running'
  );

  const start = useStartRun();
  const past = useRunPastDays();
  const turnOn = useSetWanted();
  const isSaving = start.isPending || past.isPending || turnOn.isPending;
  const isDone = start.isSuccess || past.isSuccess;

  const groups = groupsOf(detail.blocks);
  const changes = changesOf(groups, typed);
  const isPaused = detail.wanted !== 'on';
  const willTurnOn = isPaused && turnsOn;
  const count = preview.data?.count ?? 0;
  const next = Math.max(0, ...detail.recent.map((run) => run.number)) + 1;
  // Past days also take numbers while they run, so then the next number is not certain.
  const name = jobs.length ? 'The new run' : `Run ${next}`;

  const dayProblem = !day
    ? 'Write a day.'
    : day > today
      ? 'The day cannot be after today.'
      : undefined;
  const oneProblem = dayProblem ?? (jsonProblem && 'Correct the JSON first.');
  const stopWhy =
    unavailable(detail) ??
    (mode === 'one'
      ? (oneProblem ?? firstProblem(groups, typed))
      : isRangeGood && preview.data && count === 0
        ? 'None of these days would run.'
        : undefined);
  const isPreviewReady = isRangeGood && count > 0 && !preview.isPlaceholderData;
  const canStart = !stopWhy && (mode === 'one' || isPreviewReady);

  const startOne = () =>
    start.mutate(
      { ...of, as_of: day, note: note.trim(), settings: toSend(changes) },
      { onSuccess: (run) => props.onStarted(run.number) }
    );
  const handleStart = () => {
    if (mode === 'past') past.mutate({ ...of, ...days });
    else if (willTurnOn) turnOn.mutate({ ...of, wanted: 'on' }, { onSuccess: startOne });
    else startOne();
  };

  const isSavedOnly = detail.engine.state === 'down';
  const startWord = isSavedOnly
    ? 'Save, and start later'
    : mode === 'past'
      ? count
        ? `Start ${plural(count, 'run')}`
        : 'Start'
      : jobs.length
        ? 'Start a run'
        : `Start run ${next}`;

  return (
    <Card label="Start a run">
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)',
          '@media (max-width: 1100px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
        })}
      >
        <fieldset
          disabled={isDone || isSaving}
          className={css({
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            minWidth: 0,
            margin: 0,
            border: 0,
            padding: '18px 24px 20px',
            [NARROW]: { padding: '16px' },
          })}
        >
          <Title about={<Trigger airflowId={detail.engine_id} />}>Start a run</Title>
          {!isByData && <ModeChoice mode={mode} onChange={setMode} />}
          {mode === 'one' ? (
            <>
              <DayField day={day} today={today} problem={dayProblem} onChange={setDay} />
              {isPaused && (
                <PauseChoice pipeline={detail} turnsOn={turnsOn} onChange={setTurnsOn} />
              )}
              {groups.length > 0 && (
                <SettingsForm
                  groups={groups}
                  day={day}
                  typed={typed}
                  onChange={(next, nextDay) => {
                    setTyped(next);
                    if (nextDay) setDay(nextDay);
                  }}
                  onJsonProblem={setJsonProblem}
                />
              )}
              <Labelled
                label={
                  <>
                    Note{' '}
                    <span style={{ fontWeight: 400, color: INK.soft }}>
                      (optional, everyone in the project sees it)
                    </span>
                  </>
                }
              >
                <input
                  type="text"
                  maxLength={200}
                  placeholder="Why you start this run"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  className={css({ ...INPUT, width: '100%' })}
                />
              </Labelled>
            </>
          ) : (
            <PastDaysFields days={days} today={today} preview={preview} onChange={setDays} />
          )}
        </fieldset>
        <section
          aria-label="What will happen"
          className={css({
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            minWidth: 0,
            padding: '18px 24px 20px',
            backgroundColor: '#FAFCFD',
            borderLeft: `1px solid ${LINE}`,
            '@media (max-width: 1100px)': { borderLeft: 0, borderTop: `1px solid ${LINE}` },
            [NARROW]: { padding: '16px' },
          })}
        >
          {isDone ? (
            <Started
              title={
                start.data
                  ? `Run ${start.data.number} is ${isSavedOnly ? 'saved' : 'asked for'}`
                  : `${plural(past.data?.total ?? count, 'past day')} asked for`
              }
              text={
                start.data
                  ? 'You can follow it in the card below.'
                  : 'They run one after the other. Schedules shows how far they are.'
              }
              link={
                start.data
                  ? {
                      to: chosenPath(of.project, of.pipeline, start.data.number),
                      label: 'Open the run',
                    }
                  : { to: '/schedules', label: 'Open Schedules' }
              }
              onAnother={props.onAnother}
            />
          ) : (
            <>
              <Title>What will happen</Title>
              {mode === 'one' ? (
                !oneProblem && (
                  <WillHappen
                    wish={{
                      kind: 'one',
                      detail,
                      runs,
                      now,
                      name,
                      day,
                      changes,
                      turnsOn: willTurnOn,
                    }}
                  />
                )
              ) : (
                <WillHappen
                  wish={{
                    kind: 'past',
                    detail,
                    runs,
                    now,
                    jobs,
                    preview: (isRangeGood && preview.data) || { days: [], count: 0, seconds: null },
                  }}
                />
              )}
              <div className={css({ marginTop: 'auto', paddingTop: '4px' })}>
                {(start.error ?? past.error ?? turnOn.error) ? (
                  <Problem error={start.error ?? past.error ?? turnOn.error} />
                ) : null}
                {stopWhy && <FieldError>{stopWhy}</FieldError>}
                <div
                  className={css({
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '8px 12px',
                    paddingTop: '10px',
                  })}
                >
                  <Button disabled={!canStart} isLoading={isSaving} onClick={handleStart}>
                    {startWord}
                  </Button>
                  {(changes.length > 0 || note || jsonProblem || day !== today) && (
                    <TextButton onClick={props.onAnother}>Put everything back</TextButton>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </Card>
  );
}

/** Why nothing can be asked for now, whatever the form says. */
function unavailable({ engine, ready, ready_problem }: PipelineDetail): string | undefined {
  if (engine.state === 'off') return engine.message;
  if (ready === 'error') return ready_problem ?? 'Airflow could not read this pipeline.';
  return undefined;
}

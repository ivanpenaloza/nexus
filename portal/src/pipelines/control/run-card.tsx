import { useEffect, useRef } from 'react';
import { useStyletron } from 'baseui';

import { Loaded } from '../../components/layout';
import { TextLink } from '../../components/text-link';
import { isUnfinished, useNow, useRun } from '../hooks';
import { markOfRun, RUN_WORDS, StatePill } from '../marks';
import { Card, INK, LINE } from '../parts';
import { chosenPath } from '../paths';
import { lasted, secondsOf, shortDay } from '../time';
import { RunBlocks } from './run-blocks';
import { AgainDialog, MarkDialog, StopDialog } from './run-dialogs';
import { RunStrip } from './run-strip';
import { NARROW, Note, PlainButton } from './ui';
import { momentOf, plural, settingText, startedBy } from './words';

import type { StyleObject } from 'styletron-react';
import type { ControlChoice } from '../paths';
import type { PipelineDetail, RunBrief, RunDetail } from '../types';

type Ask = 'stop' | 'again' | 'mark';
type Props = {
  detail: PipelineDetail;
  runs: RunBrief[];
  chosen: number;
  choice: ControlChoice;
  /** Changes the choice in the address. */
  onChoose: (choice: ControlChoice) => void;
  onDone: (text: string, run: number) => void;
};

const PADDED: StyleObject = {
  padding: '14px 24px',
  [NARROW]: { paddingLeft: '16px', paddingRight: '16px' },
};
const RULED: StyleObject = { ...PADDED, borderTop: `1px solid ${LINE}` };

/** One run: its state, its blocks, and what can be done to it. */
export function RunCard(props: Props) {
  const [css] = useStyletron();
  const { detail, runs, chosen, choice } = props;
  const run = useRun(detail.project, detail.key, chosen);
  const place = useRef<HTMLDivElement>(null);
  const isWanted = useRef(choice.run !== undefined && choice.do !== 'start');

  // Someone came here for this run, so the page opens at it, once it has its full height.
  const isThere = run.data !== undefined;
  useEffect(() => {
    if (!isThere || !isWanted.current) return;
    isWanted.current = false;
    place.current?.scrollIntoView({ block: 'start' });
  }, [isThere]);

  return (
    <div ref={place}>
      <Card label="One run">
        <Loaded query={run}>{(data) => <RunHeader {...props} run={data} />}</Loaded>
        {runs.length > 0 && (
          <div
            className={css({
              ...RULED,
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px 24px',
            })}
          >
            <div>
              <h3 className={css({ margin: 0, fontSize: '15px', lineHeight: '21px' })}>
                Choose a run
              </h3>
              <span className={css({ fontSize: '14px', color: INK.soft })}>
                {plural(runs.length, 'run')}, {shortDay(runs[0].as_of)} to{' '}
                {shortDay(runs[runs.length - 1].as_of)}. The height is how long it took.
              </span>
            </div>
            <RunStrip
              runs={runs}
              chosen={chosen}
              onChoose={(number) => props.onChoose({ run: number })}
            />
          </div>
        )}
        {run.data && <RunBody {...props} run={run.data} />}
      </Card>
    </div>
  );
}

/** What the person may do with this run now. */
function allowed({ detail, run }: Props & { run: RunDetail }) {
  const canChange = detail.role !== 'viewer';
  return {
    stop: canChange && run.can.stop,
    again: canChange && (run.can.again || run.can.again_as_new),
    mark: canChange && run.can.mark,
    isAway: detail.engine.state === 'down' || detail.engine.state === 'off',
  };
}

function RunHeader(props: Props & { run: RunDetail }) {
  const [css] = useStyletron();
  const { detail, run, choice } = props;
  const can = allowed(props);
  const now = useNow(run.state === 'running');
  const ask = (what: Ask) => props.onChoose({ run: run.number, do: what });
  const asked = choice.do === 'stop' || choice.do === 'again' || choice.do === 'mark';
  // While another run loads, the old one is still shown; no question may be about it.
  const what = asked && run.number === props.chosen ? (choice.do as Ask) : undefined;
  const dialog = {
    detail,
    run,
    block: run.blocks.some((block) => block.id === choice.block) ? choice.block : undefined,
    onClose: () => props.onChoose({ run: run.number }),
    onDone: props.onDone,
  };
  const isOpen = what !== undefined && can[what] && !can.isAway;
  return (
    <div
      className={css({
        ...PADDED,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px 24px',
      })}
    >
      <div className={css({ flex: '1 1 420px', minWidth: 0 })}>
        <h2
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '4px 12px',
            margin: 0,
            fontSize: '20px',
            lineHeight: '28px',
          })}
        >
          Run {run.number} of {detail.name}
          <StatePill
            name={markOfRun(run)}
            word={markOfRun(run) === 'late' ? 'Finished late' : RUN_WORDS[run.state]}
          />
        </h2>
        <p
          className={css({
            margin: '3px 0 0',
            fontSize: '15px',
            lineHeight: '22px',
            color: INK.soft,
          })}
        >
          For {shortDay(run.as_of)}. {storyOf(run, detail, now)}{' '}
          <TextLink to={chosenPath(detail.project, detail.key, run.number)}>Open the run</TextLink>
        </p>
      </div>
      <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '10px' })}>
        {can.stop && (
          <PlainButton disabled={can.isAway} onClick={() => ask('stop')}>
            Stop run
          </PlainButton>
        )}
        {can.again && (
          <PlainButton disabled={can.isAway} onClick={() => ask('again')}>
            Run again
          </PlainButton>
        )}
        {can.mark && (
          <PlainButton disabled={can.isAway} onClick={() => ask('mark')}>
            Mark as
          </PlainButton>
        )}
      </div>
      {can.isAway && (can.stop || can.again || can.mark) && (
        <Note tone="warning">
          Stop, Run again and Mark as are not available until Airflow answers.
        </Note>
      )}
      {what && !can[what] && detail.role !== 'viewer' && (
        <Note tone="info">{notNow(run, what)}</Note>
      )}
      {isOpen && what === 'stop' && <StopDialog {...dialog} />}
      {isOpen && what === 'again' && <AgainDialog {...dialog} />}
      {isOpen && what === 'mark' && <MarkDialog {...dialog} />}
    </div>
  );
}

/** Why an action that somebody asked for is not possible. */
function notNow(run: RunDetail, what: Ask): string {
  const isGoing = isUnfinished(run.state);
  if (what === 'stop') return `Run ${run.number} is not running, so there is nothing to stop.`;
  if (what === 'again' && isGoing)
    return `Run ${run.number} has not ended. Stop it or wait for its end, then you can run it again.`;
  if (what === 'mark') return `Airflow does not have run ${run.number}, so it cannot be marked.`;
  return `Run ${run.number} cannot run again.`;
}

/** Where the run comes from and how it goes or went, in one or two sentences. */
function storyOf(run: RunDetail, detail: PipelineDetail, now: number): string {
  const moment = (at: string) => momentOf(at, run.as_of, detail.timezone);
  const limit = detail.finish_by && run.trigger === 'schedule' ? detail.finish_by : undefined;
  if (run.state === 'missed')
    return `It should have started at ${moment(run.expected_at)}, but it did not.`;
  if (run.state === 'requested') {
    const who = run.requested_by ? ` by ${run.requested_by}` : '';
    return `Asked for${who} at ${moment(run.expected_at)}. Airflow does not have it yet.`;
  }
  if (run.state === 'queued' || !run.started_at) {
    return detail.wanted === 'paused'
      ? 'It waits because the pipeline is paused.'
      : 'It waits for its turn. One run goes at a time.';
  }
  const start = `${startedBy(run)} at ${moment(run.started_at)}`;
  if (run.state === 'running') {
    const long = lasted(secondsOf(run, now) ?? 0);
    return `${start}, running for ${long}.${limit ? ` Must finish by ${limit}.` : ''}`;
  }
  const end = run.finished_at ? `, ended at ${moment(run.finished_at)}` : '';
  if (run.is_late && detail.finish_by) return `${start}${end}. Its limit was ${detail.finish_by}.`;
  return `${start}${end}.${run.problem ? ` ${run.problem}` : ''}`;
}

function RunBody(props: Props & { run: RunDetail }) {
  const [css] = useStyletron();
  const { detail, run } = props;
  const can = allowed(props);
  const now = useNow(run.state === 'running');
  const ask = (what: Ask) => (block: string) =>
    props.onChoose({ run: run.number, block, do: what });
  const settings = Object.entries(run.settings).flatMap(([block, values]) =>
    Object.entries(values).map(([name, value]) => {
      const info = detail.blocks.find((one) => one.id === block);
      const field = info?.fields.find((one) => one.name === name);
      return `${field?.label ?? name}: ${settingText(value, field ?? { unit: '', options: [] })}`;
    })
  );
  return (
    <>
      <div className={css({ borderTop: `1px solid ${LINE}` })}>
        <RunBlocks
          detail={detail}
          run={run}
          now={now}
          onAgain={can.again && run.can.again && !can.isAway ? ask('again') : undefined}
          onMark={can.mark && !can.isAway ? ask('mark') : undefined}
        />
      </div>
      <div className={css({ ...RULED, fontSize: '14px', lineHeight: '22px' })}>
        <h3 className={css({ margin: '0 0 6px', fontSize: '15px', lineHeight: '21px' })}>
          What was done to this run
        </h3>
        {run.note && <p className={css({ margin: '0 0 6px' })}>Note: {run.note}</p>}
        {settings.length > 0 && (
          <p className={css({ margin: '0 0 6px' })}>Only for this run: {settings.join('. ')}.</p>
        )}
        <ol
          aria-live="polite"
          className={css({ margin: 0, padding: 0, listStyle: 'none', color: INK.strong })}
        >
          {run.actions.map((action, i) => (
            <li key={i} className={css({ display: 'flex', gap: '16px', padding: '2px 0' })}>
              <span
                className={css({
                  flexShrink: 0,
                  minWidth: '66px',
                  color: INK.soft,
                  fontVariantNumeric: 'tabular-nums',
                })}
              >
                {momentOf(action.at, run.as_of, detail.timezone)}
              </span>
              <span>
                {action.user && <strong>{action.user}: </strong>}
                {action.text}
              </span>
            </li>
          ))}
          {run.actions.length === 0 && <li>Nothing yet.</li>}
        </ol>
      </div>
    </>
  );
}

import { useStyletron } from 'baseui';

import { Loading } from '../../components/layout';
import { MarkedWord, markOfBlock } from '../marks';
import { isUnfinished } from '../hooks';
import { INK, LINE } from '../parts';
import { clockWithSeconds, dayAndClock, lasted, longDay, minutes, secondsOf } from '../time';
import { RunStrip } from './run-strip';
import { limitOf } from './scale';
import { Facts, PanelTable } from './table';
import { Lead, Note, PADDING, PlainButton, SmallTitle } from './ui';
import { blockWord, counted, runStory, settingText, startedBy } from './words';

import type { PipelineDetail, RunBlock, RunDetail } from '../types';
import type { Choose } from './choice';
import type { ChosenRun } from './chosen-run';
import type { Fact } from './table';

/** What happened in a run, and each of its blocks. */
export function RunBlocks(props: {
  pipeline: PipelineDetail;
  chosen: ChosenRun;
  choose: Choose;
  now: number;
}) {
  const { pipeline, chosen, choose, now } = props;
  const { run, blocks, detail } = chosen;
  const zone = pipeline.timezone;
  const isDown = pipeline.engine.state === 'down';
  const timeOf = (block: RunBlock) =>
    block.state === 'retrying' ? null : (block.seconds ?? secondsOf(block, now));
  return (
    <>
      <Lead>
        {runStory({
          run,
          blocks,
          now,
          zone,
          limit: limitOf(run, pipeline.versions),
          usualSeconds: isDown ? null : pipeline.usual_seconds,
        })}
        {isDown && run.state === 'running' && ' There is no news since Airflow stopped answering.'}
      </Lead>
      {detail?.note && <Quote>{detail.note}</Quote>}
      <RunStrip pipeline={pipeline} chosen={chosen} now={now} />
      <PanelTable
        caption={`Blocks of run ${run.number}`}
        rows={blocks}
        rowKey={(block) => block.id}
        columns={[
          {
            label: 'Block',
            width: 27,
            cell: (block) => (
              <PlainButton onClick={() => choose({ run: run.number, block: block.id })}>
                {block.title}
              </PlainButton>
            ),
          },
          {
            label: 'State',
            width: 31,
            cell: (block) => {
              const cell = { state: block.state, attempts: block.attempts.length };
              return <MarkedWord name={markOfBlock(cell)} word={blockWord(cell)} />;
            },
          },
          {
            label: 'Started',
            width: 16,
            cell: (block) => (block.started_at ? clockWithSeconds(block.started_at, zone) : ''),
          },
          {
            label: 'Lasted',
            width: 13,
            cell: (block) => {
              const seconds = timeOf(block);
              return seconds === null ? '' : minutes(seconds);
            },
          },
          {
            label: 'Usually',
            width: 13,
            cell: (block) => (block.usual_seconds === null ? '' : minutes(block.usual_seconds)),
          },
        ]}
      />
    </>
  );
}

/** What a person wrote about the run. */
function Quote({ children }: { children: string }) {
  const [css] = useStyletron();
  return (
    <p
      className={css({
        margin: `0 ${PADDING}px 14px`,
        padding: '10px 14px',
        borderRadius: '12px',
        backgroundColor: '#F1F6F8',
        fontSize: '14px',
        lineHeight: '20px',
        color: INK.strong,
        overflowWrap: 'anywhere',
      })}
    >
      <strong>Note: </strong>
      {children}
    </p>
  );
}

/** Who did what to the run, oldest first. */
export function RunHistory({ detail, zone }: { detail?: RunDetail; zone: string }) {
  const [css] = useStyletron();
  if (!detail) return <Loading />;
  return (
    <>
      {detail.note && (
        <div className={css({ paddingTop: '14px' })}>
          <Quote>{detail.note}</Quote>
        </div>
      )}
      {detail.actions.length ? (
        <ol className={css({ listStyle: 'none', margin: 0, padding: 0, fontSize: '14px' })}>
          {detail.actions.map((action, index) => (
            <li
              key={index}
              className={css({
                display: 'grid',
                gridTemplateColumns: '150px minmax(0, 1fr)',
                gap: '12px',
                padding: `10px ${PADDING}px`,
                lineHeight: '20px',
                borderBottom: `1px solid ${LINE}`,
                color: INK.strong,
              })}
            >
              <span className={css({ color: INK.soft })}>
                {dayAndClock(action.at, Date.now(), zone)}
              </span>
              <span className={css({ overflowWrap: 'anywhere' })}>
                {action.user && <strong>{action.user}: </strong>}
                {action.text}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <Note>Nobody has done anything to this run.</Note>
      )}
    </>
  );
}

export function RunDetails(props: { pipeline: PipelineDetail; chosen: ChosenRun; now: number }) {
  const { pipeline, chosen, now } = props;
  const { run, blocks, detail } = chosen;
  const zone = pipeline.timezone;
  const limit = limitOf(run, pipeline.versions);
  const seconds = run.seconds ?? secondsOf(run, now);
  const end = run.finished_at ? new Date(run.finished_at).getTime() : null;
  const moment = (value: string | null, none: string) =>
    value
      ? dayAndClock(value, Date.now(), zone).split(',')[0] + `, ${clockWithSeconds(value, zone)}`
      : none;
  const limitWords = () => {
    if (limit === null) return 'No limit';
    const by = clockWithSeconds(limit, zone).slice(0, 5);
    if (run.state === 'failed') return `${by}, not met, the run failed`;
    if (end === null || run.state !== 'succeeded') return by;
    return end > limit ? `${by}, missed by ${lasted((end - limit) / 1000)}` : `${by}, met`;
  };
  const notStarted = isUnfinished(run.state) ? 'Not yet' : 'It did not start';
  const changed: Fact[] = Object.entries(detail?.settings ?? {}).flatMap(([id, values]) => {
    const title = blocks.find((block) => block.id === id)?.title ?? id;
    const fields = pipeline.blocks.find((block) => block.id === id)?.fields ?? [];
    return Object.entries(values).map(([name, value]) => {
      const field = fields.find((one) => one.name === name);
      return {
        name: `${title}: ${field?.label ?? name}`,
        value: settingText(field ?? { unit: '' }, value),
        airflow: name,
      };
    });
  });
  const facts: Fact[] = [
    { name: 'Started by', value: startedBy(run), airflow: 'run_type' },
    { name: 'Day it is about', value: longDay(run.as_of), airflow: 'logical_date' },
    { name: 'Asked for', value: moment(run.expected_at, 'Not known') },
    { name: 'Started', value: moment(run.started_at, notStarted), airflow: 'start_date' },
    {
      name: 'Ended',
      value: moment(run.finished_at, run.started_at ? 'Not yet' : notStarted),
      airflow: 'end_date',
    },
    ...(seconds === null
      ? []
      : [
          {
            name: 'Lasted',
            value: `${lasted(seconds)}${run.finished_at ? '' : ' so far'}`,
            airflow: 'duration',
          },
        ]),
    { name: 'Must finish by', value: limitWords() },
    {
      name: 'Pipeline version',
      value: String(run.version),
      airflow: detail?.engine_id ?? pipeline.engine_id,
    },
    ...(detail
      ? [
          detail.engine_run_id
            ? {
                name: 'Name in Airflow',
                value: `Run ${run.number}`,
                airflow: detail.engine_run_id,
              }
            : { name: 'Name in Airflow', value: 'Airflow does not have this run' },
        ]
      : []),
  ];
  return (
    <>
      <Facts hasAirflow caption={`Details of run ${run.number}`} facts={facts} />
      {changed.length > 0 && (
        <>
          <SmallTitle>{counted(changed.length, 'setting')} changed only for this run</SmallTitle>
          <Facts hasAirflow caption="Settings of this run" facts={changed} />
        </>
      )}
    </>
  );
}

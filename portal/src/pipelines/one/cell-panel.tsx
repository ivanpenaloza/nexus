import { TextLink } from '../../components/text-link';
import { Mark, MarkedWord } from '../marks';
import { clockWithSeconds, lasted, minutes, secondsOf } from '../time';
import { isUnfinished } from '../hooks';
import { blockPath } from '../paths';
import { triesWords } from './pipeline-details';
import { Facts, PanelTable } from './table';
import { Lead, Note, SmallTitle } from './ui';
import { isOutside, limitText, metricText, settingText } from './words';

import type { BlockInfo, PipelineDetail, RunBlock } from '../types';
import type { ChosenRun } from './chosen-run';
import type { Fact } from './table';

/** What a block did in one run, in a sentence or two. */
export function blockStory(props: {
  block: RunBlock;
  chosen: ChosenRun;
  now: number;
  zone: string;
}): string {
  const { block, chosen, now, zone } = props;
  const seconds = block.seconds ?? secondsOf(block, now);
  const usually =
    block.usual_seconds === null ? '' : ` It usually takes ${lasted(block.usual_seconds)}.`;
  const after = seconds === null ? '' : ` after ${lasted(seconds)}`;
  const failedIn = chosen.run.failed_block?.title;
  switch (block.state) {
    case 'waiting':
      return `It starts when the blocks before it finish.${usually}`;
    case 'queued':
      return `It is ready, and waits for a free place.${usually}`;
    case 'running':
      return `Running${seconds === null ? '' : ` for ${lasted(seconds)}`}.${usually}`;
    case 'retrying': {
      const when = block.retry_at ? ` at ${clockWithSeconds(block.retry_at, zone)}` : ' soon';
      const message = block.message ?? block.attempts.at(-1)?.message ?? '';
      return `Try ${block.attempts.length} failed. ${message} The next one starts${when}.`;
    }
    case 'succeeded': {
      const at = block.finished_at ? ` at ${clockWithSeconds(block.finished_at, zone)}` : '';
      const tries = block.attempts.length;
      return `Finished${at}${after}${tries > 1 ? `, on try ${tries}` : ''}.${usually}`;
    }
    case 'failed':
      return `Failed${after}. ${block.message ?? block.attempts.at(-1)?.message ?? ''}`.trim();
    case 'stopped':
      return block.message ?? `Stopped${after}.`;
    case 'skipped':
      return block.message ?? 'A person marked it as skipped, so it did not run.';
    case 'not_run':
      return failedIn && failedIn !== block.title
        ? `It did not run, because ${failedIn} failed.`
        : 'It did not run.';
  }
}

export function CellOverview(props: {
  pipeline: PipelineDetail;
  chosen: ChosenRun;
  block: RunBlock;
  now: number;
}) {
  const { pipeline, chosen, block, now } = props;
  const zone = pipeline.timezone;
  const page = blockPath(pipeline.project, pipeline.key, chosen.run.number, block.id);
  return (
    <>
      <Lead>
        {blockStory({ block, chosen, now, zone })}{' '}
        {block.attempts.length > 0 && <TextLink to={page}>See its log</TextLink>}
      </Lead>
      {block.attempts.length > 0 && (
        <>
          <SmallTitle>Tries</SmallTitle>
          <PanelTable
            caption="Tries of the block"
            rows={block.attempts}
            rowKey={(one) => one.attempt}
            columns={[
              {
                label: 'Try',
                width: 14,
                cell: (one) => one.attempt,
              },
              {
                label: 'State',
                width: 50,
                cell: (one) => {
                  const mark =
                    one.state === 'succeeded'
                      ? 'finished'
                      : one.state === 'running'
                        ? 'running'
                        : one.state === 'stopped'
                          ? 'stopped'
                          : 'failed';
                  return (
                    <>
                      <MarkedWord name={mark} />
                      {one.message && one.message !== block.message && <div>{one.message}</div>}
                    </>
                  );
                },
              },
              {
                label: 'Started',
                width: 20,
                cell: (one) => (one.started_at ? clockWithSeconds(one.started_at, zone) : ''),
              },
              {
                label: 'Lasted',
                width: 16,
                cell: (one) => {
                  const seconds = one.seconds ?? secondsOf(one, now);
                  return seconds === null ? '' : minutes(seconds);
                },
              },
            ]}
          />
        </>
      )}
      {block.metrics.length > 0 && (
        <>
          <SmallTitle>Numbers it left</SmallTitle>
          <PanelTable
            caption="Numbers of the block"
            rows={block.metrics}
            rowKey={(metric) => metric.name}
            columns={[
              { label: 'Number', width: 44, cell: (metric) => metric.label },
              {
                label: 'Value',
                width: 26,
                cell: (metric) => {
                  const value = metricText(metric.value, metric.unit);
                  if (metric.at_least === null && metric.at_most === null) return value;
                  const isBad = isOutside(metric.value, metric);
                  return (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Mark
                        name={isBad ? 'failed' : 'finished'}
                        label={isBad ? 'Outside its limit' : 'Within its limit'}
                      />
                      {value}
                    </span>
                  );
                },
              },
              { label: 'Limit', width: 30, cell: limitText },
            ]}
          />
        </>
      )}
      {!block.attempts.length && (
        <Note>There is no log and there are no numbers, because it has not started.</Note>
      )}
    </>
  );
}

export function CellDetails(props: {
  pipeline: PipelineDetail;
  chosen: ChosenRun;
  block: RunBlock;
  info?: BlockInfo;
  now: number;
}) {
  const { pipeline, chosen, block, info, now } = props;
  const zone = pipeline.timezone;
  const seconds = block.seconds ?? secondsOf(block, now);
  const none =
    block.attempts.length || isUnfinished(chosen.run.state) ? 'Not yet' : 'It did not start';
  const own = chosen.detail?.settings[block.id] ?? {};
  const facts: Fact[] = [
    {
      name: 'Started',
      value: block.started_at ? clockWithSeconds(block.started_at, zone) : none,
      airflow: 'start_date',
    },
    {
      name: 'Ended',
      value: block.finished_at ? clockWithSeconds(block.finished_at, zone) : none,
      airflow: 'end_date',
    },
    ...(seconds === null ? [] : [{ name: 'Lasted', value: lasted(seconds), airflow: 'duration' }]),
    {
      name: 'Tries',
      value: `${block.attempts.length || 'None'}. ${triesWords(pipeline)}`,
      airflow: 'try_number',
    },
    ...(info
      ? [
          { name: 'Places it takes', value: String(info.places), airflow: 'pool_slots' },
          { name: 'Kind of block', value: info.block },
        ]
      : []),
    { name: 'Name in Airflow', value: block.title, airflow: block.id },
  ];
  const settings: Fact[] = (info?.fields ?? []).map((field) => {
    const isOwn = field.name in own;
    const text = settingText(field, isOwn ? own[field.name] : field.value);
    return {
      name: field.label,
      value: isOwn ? `${text}, only for this run` : text,
      airflow: field.name,
    };
  });
  // The settings of another version of the pipeline could be different ones.
  const areKnown = chosen.run.version === pipeline.version && settings.length > 0;
  return (
    <>
      <Facts hasAirflow caption={`${block.title} in run ${chosen.run.number}`} facts={facts} />
      {areKnown && (
        <>
          <SmallTitle>Settings used</SmallTitle>
          <Facts hasAirflow caption="Settings used" facts={settings} />
        </>
      )}
    </>
  );
}

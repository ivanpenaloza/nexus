import { MONO } from '../parts';
import { lasted } from '../time';
import { Facts, PanelTable } from './table';
import { Note, PlainButton } from './ui';
import { counted, dayWords, listed, modeWords, whenWords, zoneWords } from './words';

import type { PipelineDetail } from '../types';
import type { Choose } from './choice';
import type { Fact } from './table';

/** Titles of the blocks right before and right after one. */
export function neighboursOf(pipeline: PipelineDetail, id: string) {
  const titles = (ids: string[]) =>
    listed(pipeline.blocks.filter((block) => ids.includes(block.id)).map((block) => block.title)) ||
    'Nothing';
  return {
    before: titles(pipeline.connections.filter((c) => c.to === id).map((c) => c.from)),
    after: titles(pipeline.connections.filter((c) => c.from === id).map((c) => c.to)),
  };
}

export const triesWords = ({ tries, retry_minutes }: PipelineDetail) =>
  tries > 1 ? `Up to ${tries}, ${counted(retry_minutes, 'minute')} apart` : 'Only one';

export function BlocksTable({ pipeline, choose }: { pipeline: PipelineDetail; choose: Choose }) {
  return (
    <>
      <PanelTable
        caption="Blocks of the pipeline"
        rows={pipeline.blocks}
        rowKey={(block) => block.id}
        columns={[
          {
            label: 'Block',
            width: 27,
            cell: (block) => (
              <PlainButton onClick={() => choose({ block: block.id })}>{block.title}</PlainButton>
            ),
          },
          {
            label: 'Starts after',
            width: 25,
            cell: (block) => neighboursOf(pipeline, block.id).before,
          },
          {
            label: 'Kind',
            width: 34,
            cell: (block) => <span style={{ fontFamily: MONO, fontSize: 13 }}>{block.block}</span>,
          },
          { label: 'Places', width: 14, cell: (block) => block.places },
        ]}
      />
      <Note>
        A block is a task in Airflow. The places are shared with the other pipelines; each one is
        512 MB of memory.
      </Note>
    </>
  );
}

export function PipelineDetails({ pipeline }: { pipeline: PipelineDetail }) {
  const zone = pipeline.timezone;
  const version = pipeline.versions.find((one) => one.number === pipeline.version);
  const next =
    pipeline.wanted === 'paused'
      ? 'None while it is paused'
      : pipeline.wanted === 'pausing'
        ? 'None. It pauses when the run that is going ends'
        : pipeline.next_runs.length
          ? whenWords(pipeline.next_runs[0], zone)
          : 'Only when someone starts it';
  const facts: Fact[] = [
    {
      name: 'Schedule',
      value: `${pipeline.schedule_text}, ${zoneWords(zone)}`,
      airflow: pipeline.schedule ?? 'schedule: None',
    },
    { name: 'Must finish by', value: pipeline.finish_by ?? 'No limit' },
    {
      name: 'Usually takes',
      value:
        pipeline.usual_seconds === null
          ? 'Not known yet'
          : `${lasted(pipeline.usual_seconds)}, the middle of the last good runs`,
    },
    { name: 'Next run', value: next[0].toUpperCase() + next.slice(1), airflow: 'next_dagrun' },
    { name: 'Tries of a block', value: triesWords(pipeline), airflow: 'retries' },
    {
      name: 'Runs until now',
      value: pipeline.first_day
        ? `${pipeline.runs_total}, the first for ${dayWords(pipeline.first_day)}`
        : 'None',
    },
    ...(pipeline.description
      ? [{ name: 'What it does', value: pipeline.description, airflow: 'description' }]
      : []),
    ...(pipeline.model_name
      ? [
          {
            name: 'Model',
            value: [pipeline.model_name, modeWords(pipeline).toLowerCase()]
              .filter(Boolean)
              .join(', '),
          },
        ]
      : []),
    {
      name: 'Pipeline version',
      value: version
        ? `${version.number}, published by ${version.created_by} ${whenWords(version.created_at, zone)}`
        : pipeline.version,
    },
    { name: 'Name in Airflow', value: pipeline.name, airflow: pipeline.engine_id },
  ];
  return <Facts hasAirflow caption={`Details of ${pipeline.name}`} facts={facts} />;
}

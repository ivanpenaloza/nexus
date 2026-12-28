import { useState } from 'react';

import { TextLink } from '../../components/text-link';
import { TextButton } from '../control/ui';
import { momentOf } from '../control/words';
import { INK, LINE, MONO } from '../parts';
import { minutes, secondsOf, timeLimit } from '../time';
import { Pad } from './pad';

import type { BlockDetail, PipelineDetail, RunDetail } from '../types';

const PLACE_MB = 512;

type Fact = { name: string; text: string; isCode?: boolean };

/** Where and when the block ran, and what Airflow calls it. */
export function DetailsTab(props: {
  detail: PipelineDetail;
  run: RunDetail | undefined;
  data: BlockDetail;
  now: number;
}) {
  const { detail, run, data, now } = props;
  const { info, block } = data;
  const tried = block.attempts.find((one) => one.attempt === data.attempt);
  const seconds = tried ? (tried.seconds ?? secondsOf(tried, now)) : null;
  const moment = (at: string) => momentOf(at, data.run.as_of, detail.timezone);
  const mode: Fact[] = [
    { name: 'Pool', text: 'blocks' },
    { name: 'Places it takes', text: String(info.places) },
    { name: 'Memory limit', text: `${(info.places * PLACE_MB).toLocaleString('en-US')} MB` },
    { name: 'Time limit', text: timeLimit(info.timeout_minutes) },
  ];
  const times: Fact[] = [
    { name: 'Started', text: tried?.started_at ? moment(tried.started_at) : 'Not started' },
    ...(tried
      ? [{ name: 'Ended', text: tried.finished_at ? moment(tried.finished_at) : 'Not yet' }]
      : []),
    ...(seconds === null ? [] : [{ name: 'Lasted', text: minutes(seconds) }]),
    ...(info.usual_seconds === null
      ? []
      : [{ name: 'Usual time', text: minutes(info.usual_seconds) }]),
    ...(detail.finish_by ? [{ name: 'Run must finish by', text: detail.finish_by }] : []),
  ];
  const names: Fact[] = [
    ...(run
      ? [
          { name: 'Dag', text: run.engine_id, isCode: true },
          run.engine_run_id
            ? { name: 'Dag run', text: run.engine_run_id, isCode: true }
            : { name: 'Dag run', text: 'Airflow does not have this run' },
        ]
      : []),
    { name: 'Task', text: info.id, isCode: true },
    { name: 'Operator', text: 'RunBlock' },
    { name: 'Kind of block', text: info.block, isCode: true },
    ...(tried ? [{ name: 'Try number', text: String(tried.attempt) }] : []),
  ];
  return (
    <Pad>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(270px, 100%), 1fr))',
          gap: '20px 36px',
        }}
      >
        <Facts title={tried ? 'Where it ran' : 'Where it will run'} facts={mode} />
        <Facts title="Times" facts={times} />
        <Facts title="Names in Airflow" facts={names} />
      </div>
      <span>
        <TextLink to="/engine">See what uses the places now</TextLink>
      </span>
    </Pad>
  );
}

function Facts({ title, facts }: { title: string; facts: Fact[] }) {
  return (
    <section aria-label={title} style={{ minWidth: 0 }}>
      <h3 style={{ margin: 0, fontSize: 15, lineHeight: '22px' }}>{title}</h3>
      <dl style={{ margin: '4px 0 0' }}>
        {facts.map((fact, i) => (
          <div
            key={fact.name}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0 10px',
              minHeight: 26,
              padding: '7px 0',
              borderTop: i ? `1px solid ${LINE}` : undefined,
            }}
          >
            <dt style={{ color: INK.soft }}>{fact.name}</dt>
            <dd style={{ display: 'flex', alignItems: 'center', margin: 0, minWidth: 0 }}>
              <span
                style={{
                  fontWeight: fact.isCode ? 500 : 600,
                  fontFamily: fact.isCode ? MONO : undefined,
                  fontSize: fact.isCode ? 13 : undefined,
                  overflowWrap: 'anywhere',
                }}
              >
                {fact.text}
              </span>
              {fact.isCode && <Copy name={fact.name} text={fact.text} />}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Puts a text in the clipboard and says so. */
export function Copy({ name, text }: { name: string; text: string }) {
  const [isCopied, setIsCopied] = useState(false);
  // Browsers only give the clipboard to pages served safely.
  if (!navigator.clipboard) return null;
  const handleClick = () =>
    navigator.clipboard.writeText(text).then(
      () => setIsCopied(true),
      () => setIsCopied(false)
    );
  return (
    <TextButton
      label={isCopied ? `${name} copied` : `Copy ${name}`}
      onClick={() => void handleClick()}
    >
      {isCopied ? 'Copied' : 'Copy'}
    </TextButton>
  );
}

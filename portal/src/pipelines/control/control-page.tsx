import { useState } from 'react';
import { useStyletron } from 'baseui';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { EmptyState, Loaded, PageHeader } from '../../components/layout';
import { TextLink } from '../../components/text-link';
import { dataPath } from '../../data/paths';
import { Trail } from '../../shell/trail';
import { isCleaning } from '../about-data';
import { usePipeline, usePipelines, useRuns } from '../hooks';
import { Done, EngineNotice, INK } from '../parts';
import { controlPath, pipelinePath } from '../paths';
import { dayAndClock } from '../time';
import { RunCard } from './run-card';
import { StartCard } from './start-card';
import { INPUT, Labelled, Note } from './ui';
import { lowerFirst } from './words';

import type { ControlChoice } from '../paths';
import type { PipelineDetail } from '../types';

const DAY = /^\d{4}-\d\d-\d\d$/;
const DO = ['start', 'past', 'stop', 'again', 'mark'] as const;

/** Reads the choice in the address and ignores what it does not understand. */
function readChoice(query: URLSearchParams): ControlChoice {
  const run = Number(query.get('run'));
  const day = (name: string) => {
    const text = query.get(name);
    return text && DAY.test(text) ? text : undefined;
  };
  return {
    run: Number.isInteger(run) && run > 0 ? run : undefined,
    block: query.get('block') ?? undefined,
    do: DO.find((one) => one === query.get('do')),
    first: day('first'),
    last: day('last'),
  };
}

/** Start, stop or repeat a run. */
export function ControlPage() {
  const { project = '', pipeline: key = '' } = useParams();
  const detail = usePipeline(project, key);
  return (
    <>
      <Trail
        steps={[
          { label: 'Pipelines', to: '/pipelines' },
          { label: detail.data?.name ?? key, to: pipelinePath(project, key) },
          { label: 'Start, stop or repeat' },
        ]}
      />
      <PageHeader
        title="Start, stop or repeat a run"
        lead={detail.data && leadOf(detail.data)}
        actions={<PipelineChoice project={project} pipeline={key} />}
      />
      <Loaded query={detail}>
        {(data) => <Content key={`${project}/${key}`} detail={data} />}
      </Loaded>
    </>
  );
}

function leadOf(detail: PipelineDetail): string {
  const { mode, model_version: model, timezone } = detail;
  const role =
    model === null || mode === 'manual'
      ? ''
      : mode === 'trial'
        ? `, trial of version ${model}`
        : `, version ${model} in production`;
  const limit = detail.finish_by ? `, must finish by ${detail.finish_by}` : '';
  const [next] = detail.next_runs;
  const paused = detail.paused_by ? `Paused by ${detail.paused_by}.` : 'Paused.';
  const later =
    detail.wanted === 'paused'
      ? ` ${paused}`
      : next
        ? ` Next run ${lowerFirst(dayAndClock(next, Date.now(), timezone))}.`
        : '';
  return `Pipeline version ${detail.version}${role}. ${detail.schedule_text}${limit}.${later}`;
}

/** Goes to the same screen of another pipeline. */
function PipelineChoice({ project, pipeline }: { project: string; pipeline: string }) {
  const [css] = useStyletron();
  const navigate = useNavigate();
  const all = usePipelines().data?.pipelines ?? [];
  const projects = [...new Map(all.map((one) => [one.project, one.project_name]))];
  if (all.length < 2) return null;
  const optionsOf = (of: string) =>
    all
      .filter((one) => one.project === of)
      .map((one) => (
        <option key={one.key} value={`${one.project}/${one.key}`}>
          {one.name}
        </option>
      ));
  return (
    <Labelled label="Pipeline" style={{ width: 300, maxWidth: '100%' }}>
      <select
        value={`${project}/${pipeline}`}
        onChange={(event) => {
          const [toProject, toPipeline] = event.target.value.split('/');
          navigate(controlPath(toProject, toPipeline));
        }}
        className={css({ ...INPUT, width: '100%', fontWeight: 600 })}
      >
        {projects.length === 1
          ? optionsOf(projects[0][0])
          : projects.map(([of, name]) => (
              <optgroup key={of} label={name}>
                {optionsOf(of)}
              </optgroup>
            ))}
      </select>
    </Labelled>
  );
}

function Content({ detail }: { detail: PipelineDetail }) {
  const [css] = useStyletron();
  const [query, setQuery] = useSearchParams();
  const [done, setDone] = useState<string>();
  const choice = readChoice(query);
  const page = useRuns(detail.project, detail.key, 31);
  const runs = page.data?.runs ?? [];
  const chosen = choice.run ?? detail.last_run?.number;

  const choose = (next: ControlChoice) => {
    const [, text = ''] = controlPath('', '', next).split('?');
    setQuery(text, { replace: true });
  };
  return (
    <div
      className={css({ display: 'flex', flexDirection: 'column', gap: '18px', color: INK.strong })}
    >
      {detail.engine.state !== 'ok' && <EngineNotice engine={detail.engine} />}
      {detail.ready !== 'ready' && <ReadyNote detail={detail} />}
      {detail.role === 'viewer' ? (
        <Note tone="info">
          You are a viewer, so you can look but not start, stop or repeat a run. Ask an owner or an
          editor of {detail.project_name}.
        </Note>
      ) : isCleaning(detail.blocks) ? (
        <Note tone="info">
          This pipeline starts by itself when a file is uploaded.{' '}
          <TextLink to={dataPath(detail.project)}>Upload it in Data</TextLink>
        </Note>
      ) : (
        <StartCard
          detail={detail}
          runs={runs}
          choice={choice}
          onStarted={(run) => choose({ run })}
        />
      )}
      {chosen === undefined ? (
        <EmptyState title="No runs yet">
          The runs of this pipeline appear here, with what you can do to each.
        </EmptyState>
      ) : (
        <RunCard
          detail={detail}
          runs={runs}
          chosen={chosen}
          choice={choice}
          onChoose={choose}
          onDone={(text, run) => {
            choose({ run });
            setDone(text);
          }}
        />
      )}
      {done && <Done onClose={() => setDone(undefined)}>{done}</Done>}
    </div>
  );
}

function ReadyNote({ detail }: { detail: PipelineDetail }) {
  return detail.ready === 'waiting' ? (
    <Note tone="info">
      Airflow is still reading this pipeline. A run you start now begins when it is ready.
    </Note>
  ) : (
    <Note tone="warning">
      Airflow could not read this pipeline. {detail.ready_problem} No run can start.
    </Note>
  );
}

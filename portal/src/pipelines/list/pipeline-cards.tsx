import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { Card, Code, OnSwitch } from '../parts';
import { pipelinePath } from '../paths';
import { lasted } from '../time';
import { LastRun } from './last-run';
import { Notes } from './notes';
import { PersonTag } from './person-tag';
import { BarsLegend, RunBars } from './run-bars';
import { StartLink } from './start-link';
import { DETAIL, LABEL, LINK, MIDDLE, NARROW, VALUE, WIDE } from './styles';
import { canEdit, idOf, modeWords, nextRunWords } from './words';

import type { Pipeline } from '../types';
import type { ReactNode } from 'react';

type Props = {
  pipelines: Pipeline[];
  now: string;
  /** The last news of Airflow, when it is not answering. */
  seenAt?: string | null;
};

/** One card per pipeline. Also used in the Pipelines tab of a project. */
export function PipelineCards({ pipelines, now, seenAt = null }: Props) {
  const [css] = useStyletron();
  const hasStart = pipelines.some(canEdit);
  if (!pipelines.length) return null;
  return (
    <>
      <ul
        aria-label="Pipelines"
        className={css({
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          margin: 0,
          padding: 0,
          listStyle: 'none',
        })}
      >
        {pipelines.map((pipeline) => (
          <li key={idOf(pipeline)}>
            <Card label={pipeline.name}>
              <PipelineRow pipeline={pipeline} now={now} seenAt={seenAt} hasStart={hasStart} />
              <Notes pipeline={pipeline} />
            </Card>
          </li>
        ))}
      </ul>
      <BarsLegend withUsual />
    </>
  );
}

function PipelineRow(props: {
  pipeline: Pipeline;
  now: string;
  seenAt: string | null;
  hasStart: boolean;
}) {
  const [css] = useStyletron();
  const { pipeline, now, seenAt, hasStart } = props;
  const next = nextRunWords(pipeline, now);
  const start = hasStart ? { columns: ' 76px', area: ' go' } : { columns: '', area: '' };
  return (
    <div
      className={css({
        display: 'grid',
        alignItems: 'start',
        fontVariantNumeric: 'tabular-nums',
        [WIDE]: {
          gridTemplateColumns: `52px minmax(0, 1fr) 156px 212px 150px 316px${start.columns}`,
          gridTemplateAreas: `"switch name schedule last next runs${start.area}"`,
          gap: '14px 18px',
          padding: '13px 18px 12px 16px',
        },
        [MIDDLE]: {
          gridTemplateColumns: `52px minmax(0, 1fr) minmax(0, 1fr) 300px${start.columns}`,
          gridTemplateAreas: `"switch name name last${start.area}" ". schedule next runs${start.area && ' runs'}"`,
          gap: '14px 18px',
          padding: '13px 18px 12px 16px',
        },
        [NARROW]: {
          gridTemplateColumns: `52px minmax(0, 1fr) minmax(0, 1fr)${hasStart ? ' auto' : ''}`,
          gridTemplateAreas: hasStart
            ? '"switch name name go" "last last last last" "schedule schedule next next" "runs runs runs runs"'
            : '"switch name name" "last last last" "schedule schedule next" "runs runs runs"',
          gap: '14px 10px',
          padding: '14px 12px',
        },
      })}
    >
      <Part area="switch">
        <OnSwitch pipeline={pipeline} />
      </Part>
      <Part area="name">
        <Name pipeline={pipeline} />
      </Part>
      <Part area="schedule" label="Schedule">
        <span className={css(VALUE)}>{pipeline.schedule_text}</span>
        {pipeline.usual_seconds !== null && (
          <span className={css(DETAIL)}>usually {lasted(pipeline.usual_seconds)}</span>
        )}
      </Part>
      <Part area="last" label="Last run">
        <LastRun pipeline={pipeline} now={now} seenAt={seenAt} />
      </Part>
      <Part area="next" label="Next run">
        <span className={css(VALUE)}>{next.value}</span>
        <span className={css(DETAIL)}>{next.detail}</span>
      </Part>
      <Part area="runs">
        <RunBars pipeline={pipeline} now={now} />
      </Part>
      {hasStart && (
        <Part area="go">
          {canEdit(pipeline) && pipeline.ready !== 'error' && <StartLink pipeline={pipeline} />}
        </Part>
      )}
    </div>
  );
}

function Part(props: { area: string; label?: string; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        gridArea: props.area,
        minWidth: 0,
        textAlign: props.area === 'go' ? 'right' : 'left',
        overflowWrap: 'break-word',
      })}
    >
      {props.label && <span className={css(LABEL)}>{props.label}</span>}
      {props.children}
    </div>
  );
}

function Name({ pipeline }: { pipeline: Pipeline }) {
  const [css] = useStyletron();
  return (
    <>
      <h2 className={css({ margin: 0, fontSize: '16px', lineHeight: '23px', fontWeight: 700 })}>
        <Link
          to={pipelinePath(pipeline.project, pipeline.key)}
          className={css({ ...LINK, fontWeight: 700 })}
        >
          {pipeline.name}
        </Link>
      </h2>
      <span className={css(DETAIL)}>
        {pipeline.project_name}. {modeWords(pipeline)}
      </span>
      <span
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '2px 10px',
          lineHeight: '20px',
        })}
      >
        <Code>{pipeline.engine_id}</Code>
        <PersonTag pipeline={pipeline} />
      </span>
    </>
  );
}

import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { Card, Code, INK, LINE, OnSwitch } from '../parts';
import { pipelinePath } from '../paths';
import { BulkBar } from './bulk-bar';
import { PersonTag } from './person-tag';
import { LastRun } from './last-run';
import { BarsLegend, RunPicture } from './run-bars';
import { StartLink } from './start-link';
import { DETAIL, focusRing, LINK } from './styles';
import { canEdit, idOf, modeWords, nextRunWords } from './words';

import type { Pipeline } from '../types';
import type { Order, Search } from './find';
import type { ReactNode } from 'react';

type Props = {
  pipelines: Pipeline[];
  now: string;
  seenAt: string | null;
  search: Search;
  onChange: (change: Partial<Search>) => void;
};

const HEADS: { label: string; order?: Order }[] = [
  { label: 'Pipeline', order: 'name' },
  { label: 'Project', order: 'project' },
  { label: 'Runs as' },
  { label: 'Schedule' },
  { label: 'Last run', order: 'last' },
  { label: 'Last runs' },
  { label: 'Next run', order: 'next' },
];

/** The same pipelines in rows, to sort them by a column and to pause several at once. */
export function PipelineTable({ pipelines, now, seenAt, search, onChange }: Props) {
  const [css] = useStyletron();
  const [chosenIds, setChosenIds] = useState<ReadonlySet<string>>(new Set());
  const editable = pipelines.filter(canEdit);
  const chosen = editable.filter((p) => chosenIds.has(idOf(p)));
  const hasActions = editable.length > 0;
  const isAll = hasActions && chosen.length === editable.length;

  const toggle = (id: string) => {
    const next = new Set(chosenIds);
    if (!next.delete(id)) next.add(id);
    setChosenIds(next);
  };

  return (
    <>
      <Card label="Pipelines">
        <div className={css({ overflowX: 'auto' })}>
          <table
            className={css({
              width: '100%',
              minWidth: '1280px',
              borderCollapse: 'collapse',
              fontSize: '14px',
              lineHeight: '20px',
              fontVariantNumeric: 'tabular-nums',
            })}
          >
            <thead>
              <tr>
                {hasActions && (
                  <Head>
                    <Tick
                      label="Choose all pipelines shown"
                      isOn={isAll}
                      onChange={() => setChosenIds(new Set(isAll ? [] : editable.map(idOf)))}
                    />
                  </Head>
                )}
                <Head>On</Head>
                {HEADS.map((head) => (
                  <SortableHead key={head.label} {...head} search={search} onChange={onChange} />
                ))}
                {hasActions && <Head label="Start" />}
              </tr>
            </thead>
            <tbody>
              {pipelines.map((pipeline) => (
                <Row
                  key={idOf(pipeline)}
                  pipeline={pipeline}
                  now={now}
                  seenAt={seenAt}
                  hasActions={hasActions}
                  isChosen={chosen.includes(pipeline)}
                  onChoose={() => toggle(idOf(pipeline))}
                />
              ))}
            </tbody>
          </table>
        </div>
        {chosen.length > 0 && <BulkBar chosen={chosen} onDone={() => setChosenIds(new Set())} />}
      </Card>
      <BarsLegend />
    </>
  );
}

function Row(props: {
  pipeline: Pipeline;
  now: string;
  seenAt: string | null;
  hasActions: boolean;
  isChosen: boolean;
  onChoose: () => void;
}) {
  const [css] = useStyletron();
  const { pipeline, now } = props;
  const next = nextRunWords(pipeline, now);
  return (
    <tr className={css({ backgroundColor: props.isChosen ? '#EDF6F7' : '#FFFFFF' })}>
      {props.hasActions && (
        <Cell>
          {canEdit(pipeline) && (
            <Tick
              label={`Choose ${pipeline.name}`}
              isOn={props.isChosen}
              onChange={props.onChoose}
            />
          )}
        </Cell>
      )}
      <Cell>
        <OnSwitch pipeline={pipeline} />
      </Cell>
      <Cell isHeader>
        <Link
          to={pipelinePath(pipeline.project, pipeline.key)}
          className={css({ ...LINK, fontSize: '15px', fontWeight: 700 })}
        >
          {pipeline.name}
        </Link>
        <br />
        <Code>{pipeline.engine_id}</Code> <PersonTag pipeline={pipeline} />
      </Cell>
      <Cell>{pipeline.project_name}</Cell>
      <Cell detail={`pipeline version ${pipeline.version}`}>{modeWords(pipeline)}</Cell>
      <Cell detail={pipeline.finish_by ? `by ${pipeline.finish_by}` : ''}>
        <div className={css({ maxWidth: '150px', whiteSpace: 'normal' })}>
          {pipeline.schedule_text}
        </div>
      </Cell>
      <Cell>
        <div className={css({ width: '215px', whiteSpace: 'normal' })}>
          <LastRun pipeline={pipeline} now={now} seenAt={props.seenAt} />
        </div>
      </Cell>
      <Cell>
        <RunPicture pipeline={pipeline} now={now} />
      </Cell>
      <Cell detail={pipeline.wanted === 'on' ? '' : next.detail}>{next.value}</Cell>
      {props.hasActions && (
        <Cell>
          {canEdit(pipeline) && pipeline.ready !== 'error' && <StartLink pipeline={pipeline} />}
        </Cell>
      )}
    </tr>
  );
}

function Cell(props: { isHeader?: boolean; detail?: string; children?: ReactNode }) {
  const [css] = useStyletron();
  const className = css({
    padding: '10px 9px',
    borderTop: `1px solid ${LINE}`,
    textAlign: 'left',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    ':first-child': { paddingLeft: '18px' },
  });
  const content = (
    <>
      {props.children}
      {props.detail && <span className={css(DETAIL)}>{props.detail}</span>}
    </>
  );
  return props.isHeader ? (
    <th scope="row" className={className}>
      {content}
    </th>
  ) : (
    <td className={className}>{content}</td>
  );
}

function Head(props: {
  label?: string;
  sorted?: 'ascending' | 'descending';
  children?: ReactNode;
}) {
  const [css] = useStyletron();
  return (
    <th
      scope="col"
      aria-label={props.label}
      aria-sort={props.sorted}
      className={css({
        padding: '6px 9px',
        height: '32px',
        textAlign: 'left',
        whiteSpace: 'nowrap',
        fontSize: '13px',
        fontWeight: 600,
        color: INK.soft,
        ':first-child': { paddingLeft: '18px' },
      })}
    >
      {props.children}
    </th>
  );
}

function SortableHead(props: {
  label: string;
  order?: Order;
  search: Search;
  onChange: (change: Partial<Search>) => void;
}) {
  const [css] = useStyletron();
  const { label, order, search, onChange } = props;
  if (!order) return <Head>{label}</Head>;
  const isOn = search.order === order;
  // The latest run comes first, so that order goes down unless it is turned around.
  const isDown = isOn && search.isReversed !== (order === 'last');
  return (
    <Head sorted={isOn ? (isDown ? 'descending' : 'ascending') : undefined}>
      <button
        type="button"
        onClick={() => onChange({ order, isReversed: isOn && !search.isReversed })}
        className={css({
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          minHeight: '32px',
          padding: 0,
          border: 0,
          backgroundColor: 'transparent',
          color: 'inherit',
          fontFamily: 'inherit',
          fontSize: '13px',
          fontWeight: 600,
          cursor: 'pointer',
          ':focus-visible': focusRing,
        })}
      >
        {label}
        <svg
          aria-hidden
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill={isOn ? INK.strong : '#A9BEC5'}
        >
          <path d={isDown ? 'M1 3h8L5 8Z' : 'M1 7h8L5 2Z'} />
        </svg>
      </button>
    </Head>
  );
}

function Tick(props: { label: string; isOn: boolean; onChange: () => void }) {
  return (
    <input
      type="checkbox"
      aria-label={props.label}
      checked={props.isOn}
      onChange={props.onChange}
      style={{
        display: 'block',
        width: 20,
        height: 20,
        margin: 0,
        accentColor: '#00707F',
        cursor: 'pointer',
      }}
    />
  );
}

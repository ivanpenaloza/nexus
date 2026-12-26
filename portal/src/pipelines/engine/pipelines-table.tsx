import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { MarkedWord } from '../marks';
import { Card, Code, INK, LINE } from '../parts';
import { pipelinePath } from '../paths';
import { filesWords, timeOf } from './health';
import { CAPTION, LINK, NARROW, TITLE, WIDE } from './styles';
import { WantedMark } from './wanted-mark';

import type { Engine } from '../types';
import type { ReactNode } from 'react';

/** Columns that a narrow screen has no room for; what they say is then under the name. */
const ONLY_WIDE = { [NARROW]: { display: 'none' } };

const PADDING = {
  paddingTop: '12px',
  paddingBottom: '12px',
  paddingLeft: '10px',
  paddingRight: '10px',
};

type Row = Engine['pipelines'][number];

/** What was asked for in Nexus beside what Airflow has. */
export function PipelinesTable({ engine }: { engine: Engine }) {
  const [css] = useStyletron();
  const { pipelines } = engine;
  return (
    <Card label="Pipelines in Airflow">
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '4px 20px',
          padding: '16px 20px 6px',
        })}
      >
        <h2 className={css(TITLE)}>Pipelines in Airflow</h2>
        <span className={css({ fontSize: '14px', lineHeight: '20px', color: INK.soft })}>
          {agreement(engine)}{' '}
          <Link to="/pipelines" className={css({ ...LINK, whiteSpace: 'nowrap' })}>
            Open pipelines
          </Link>
        </span>
      </div>
      {pipelines.length > 0 && <Table engine={engine} />}
    </Card>
  );
}

function Table({ engine }: { engine: Engine }) {
  const [css] = useStyletron();
  return (
    <div className={css({ overflowX: 'auto' })}>
      <table
        className={css({
          width: '100%',
          [WIDE]: { minWidth: '680px' },
          borderCollapse: 'collapse',
          fontSize: '14px',
          lineHeight: '20px',
          fontVariantNumeric: 'tabular-nums',
        })}
      >
        <thead>
          <tr>
            {['Pipeline', 'Airflow id', 'Asked in Nexus', 'In Airflow', 'File last read'].map(
              (head, i) => (
                <th
                  key={head}
                  scope="col"
                  className={css({
                    ...CAPTION,
                    ...(i === 1 || i === 4 ? ONLY_WIDE : {}),
                    ...PADDING,
                    fontWeight: 600,
                    textAlign: 'left',
                    ':first-child': { paddingLeft: '20px' },
                  })}
                >
                  {head}
                </th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {engine.pipelines.map((row) => (
            <OneRow key={row.engine_id} row={row} engine={engine} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

const isAsAsked = (row: Row) => row.wanted === row.in_engine;

function agreement({ pipelines }: Engine): string {
  if (!pipelines.length) return 'You have no pipelines yet.';
  const errors = pipelines.filter((row) => row.problem).length;
  const waiting = pipelines.filter((row) => !row.problem && !isAsAsked(row)).length;
  if (errors) return `${filesWords(errors)} ${errors === 1 ? 'has' : 'have'} an error.`;
  if (waiting) return `${waiting} ${waiting === 1 ? 'change waits' : 'changes wait'} to be sent.`;
  return `${pipelines.length === 1 ? 'It is' : `All ${pipelines.length} are`} as asked. No file has an error.`;
}

function OneRow({ row, engine }: { row: Row; engine: Engine }) {
  const [css] = useStyletron();
  const style = {
    ...PADDING,
    borderTop: `1px solid ${LINE}`,
    whiteSpace: 'nowrap',
  } as const;
  const cell = css(style);
  const wideCell = css({ ...style, ...ONLY_WIDE });
  const read = row.read_at ? timeOf(row.read_at, engine.now) : 'Not yet';
  let inAirflow: ReactNode = <WantedMark wanted={row.in_engine} />;
  if (row.problem) inAirflow = <MarkedWord name="failed" word="Cannot start" />;
  return (
    <tr>
      <th
        scope="row"
        className={css({
          ...PADDING,
          paddingLeft: '20px',
          borderTop: `1px solid ${LINE}`,
          textAlign: 'left',
          fontWeight: 500,
        })}
      >
        <Link to={pipelinePath(row.project, row.key)} className={css(LINK)}>
          {row.name}
        </Link>
        <span className={css({ ...CAPTION, display: 'block' })}>
          {row.project_name}, pipeline version {row.version}
        </span>
        <span className={css({ [WIDE]: { display: 'none' } })}>
          <Code>{row.engine_id}</Code>
        </span>
      </th>
      <td className={wideCell}>
        <Code>{row.engine_id}</Code>
      </td>
      <td className={cell}>
        <WantedMark wanted={row.wanted} />
      </td>
      <td className={cell}>
        {inAirflow}
        {!row.problem && row.in_engine !== 'missing' && !isAsAsked(row) && (
          <span className={css({ ...CAPTION, display: 'block' })}>Change not sent yet</span>
        )}
      </td>
      <td className={wideCell}>
        {row.problem && (
          <span className={css({ display: 'block' })}>
            <MarkedWord name="failed" word="Has an error" />
          </span>
        )}
        {read}
      </td>
    </tr>
  );
}

import { useStyletron } from 'baseui';

import { TextLink } from '../components/text-link';
import { INK, LINE, MONO } from '../pipelines/parts';
import { pipelinePath } from '../pipelines/paths';
import { LevelTag, NARROW, Quiet, StateMark } from './bits';
import { tablePath } from './paths';
import { counted, daysWords, LEVELS, namesWords } from './words';

import type { ReactNode } from 'react';
import type { Level, LevelBrief, Table, Tables } from './types';

/** The medallion: Bronze, Silver, Gold. The two spaces between them have the arrows. */
const COLUMNS = 'minmax(0, 1fr) 40px minmax(0, 1fr) 72px minmax(0, 1fr)';
const COLUMN_OF = { bronze: 1, silver: 3, gold: 5 } as const;
type Medal = keyof typeof COLUMN_OF;
const WIRE = '#7F9EA8';

/** Every table, from left to right as the data moves. Each row is one table that people upload. */
export function Board(props: {
  project: string;
  buckets: Tables['buckets'];
  uploaded: Table[];
  gold: Table[];
  /** What to show in Gold while it has nothing. */
  noGold: ReactNode;
}) {
  const [css] = useStyletron();
  const { project, buckets, uploaded, gold } = props;
  const rows = Math.max(uploaded.length, gold.length, 1);
  return (
    <div>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: COLUMNS,
          paddingBottom: '6px',
          [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px' },
        })}
      >
        {(Object.keys(COLUMN_OF) as Medal[]).map((level) => (
          <LevelTitle key={level} level={level} bucket={buckets[level]} />
        ))}
      </div>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: COLUMNS,
          // Every row is as tall as the tallest one, so the arrows know where each card is.
          gridAutoRows: '1fr',
          [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr)', gridAutoRows: 'auto' },
        })}
      >
        {uploaded.map((table, row) => (
          <UploadedRow key={table.key} project={project} table={table} row={row} />
        ))}
        {gold.map((table, row) => (
          <Place key={table.key} level="gold" row={row}>
            <GoldCard project={project} table={table} />
          </Place>
        ))}
        {gold.length === 0 && (
          <Place level="gold" row={0}>
            {props.noGold}
          </Place>
        )}
        <Wires uploaded={uploaded} gold={gold} rows={rows} />
      </div>
    </div>
  );
}

function LevelTitle({ level, bucket }: { level: Medal; bucket: string }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        gridColumn: COLUMN_OF[level],
        gridRow: 1,
        minWidth: 0,
        [NARROW]: { gridColumn: 'auto', gridRow: 'auto' },
      })}
    >
      <h2
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '4px 10px',
          margin: 0,
          fontSize: '16px',
          lineHeight: '24px',
        })}
      >
        <LevelTag level={level} /> {LEVELS[level].about}
      </h2>
      <code
        className={css({
          display: 'block',
          paddingTop: '2px',
          fontFamily: MONO,
          fontSize: '12px',
          lineHeight: '18px',
          color: INK.soft,
          overflowWrap: 'anywhere',
        })}
      >
        {bucket}
      </code>
    </div>
  );
}

/** Puts a card in its level and row. On a narrow screen, one goes under the other. */
function Place(props: { level: Medal; row: number; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        gridColumn: COLUMN_OF[props.level],
        gridRow: props.row + 1,
        display: 'flex',
        minWidth: 0,
        // Not a gap: this way the middle of a row is also the middle of its card.
        padding: '6px 0',
        [NARROW]: { gridColumn: 'auto', gridRow: 'auto' },
      })}
    >
      {props.children}
    </div>
  );
}

function Card(props: { level: Level; isDashed?: boolean; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        flexGrow: 1,
        minWidth: 0,
        padding: '12px 16px 12px 18px',
        border: `1px ${props.isDashed ? 'dashed #A9C6CE' : `solid ${LINE}`}`,
        borderRadius: '14px',
        backgroundColor: props.isDashed ? 'transparent' : '#FFFFFF',
        boxShadow: props.isDashed ? 'none' : `inset 4px 0 0 ${LEVELS[props.level].surface}`,
        color: INK.strong,
        fontSize: '14px',
        lineHeight: '20px',
        overflowWrap: 'anywhere',
      })}
    >
      <span className={css({ display: 'none', [NARROW]: { display: 'block' } })}>
        <LevelTag level={props.level} />
      </span>
      {props.children}
    </div>
  );
}

const TITLE = { fontSize: 16, lineHeight: '23px', fontWeight: 700 };

function Version({ brief, isStillUsed }: { brief: LevelBrief; isStillUsed?: boolean }) {
  return (
    <span style={{ fontVariantNumeric: 'tabular-nums' }}>
      <strong>Version {brief.number}</strong>
      {isStillUsed && ' is still used'}, {counted(brief.rows, 'row')}
    </span>
  );
}

function UploadedRow({ project, table, row }: { project: string; table: Table; row: number }) {
  const { bronze, silver } = table.levels;
  return (
    <div role="group" aria-label={table.name} style={{ display: 'contents' }}>
      <Place level="bronze" row={row}>
        <Card level="bronze" isDashed={!bronze}>
          <span style={TITLE}>
            <TextLink to={tablePath(project, table.key)}>{table.name}</TextLink>
          </span>
          {bronze ? <Version brief={bronze} /> : <StateMark table={table} />}
          {table.outcome && (
            <Quiet>
              Says what happened later: <code style={{ fontFamily: MONO }}>{table.outcome}</code>
            </Quiet>
          )}
        </Card>
      </Place>
      <Arrow row={row} isOn={Boolean(silver)} />
      <Place level="silver" row={row}>
        <Card level="silver" isDashed={!silver}>
          {table.state === 'empty' ? (
            <Quiet>Upload a file, and Nexus cleans it.</Quiet>
          ) : (
            <StateMark table={table} />
          )}
          <Problem project={project} table={table} />
          {silver && (
            <Version
              brief={silver}
              isStillUsed={Boolean(bronze && bronze.number > silver.number)}
            />
          )}
          {silver && <Quiet>{daysWords(table.days)}</Quiet>}
          {silver && <BadRows count={silver.bad_rows} />}
        </Card>
      </Place>
    </div>
  );
}

/** Rows that broke a rule are kept apart; saying that there are none is also news. */
function BadRows({ count }: { count: number | null }) {
  if (count === null) return null;
  return <Quiet>{count ? `${counted(count, 'bad row')} in quarantine` : 'No bad rows'}</Quiet>;
}

function GoldCard({ project, table }: { project: string; table: Table }) {
  const { gold } = table.levels;
  return (
    <div role="group" aria-label={table.name} style={{ display: 'flex', flexGrow: 1, minWidth: 0 }}>
      <Card level="gold" isDashed={!gold}>
        <span style={TITLE}>
          <TextLink to={tablePath(project, table.key)}>{table.name}</TextLink>
        </span>
        <StateMark table={table} />
        <Problem project={project} table={table} />
        {gold && <Version brief={gold} />}
        {gold && <Quiet>{daysWords(table.days)}</Quiet>}
        <Quiet>
          {table.state === 'empty' ? 'Waits for ' : 'From '}
          {namesWords(table.sources)}
        </Quiet>
      </Card>
    </div>
  );
}

/** Why a table does not move, and where to do something about it. */
export function Problem({ project, table }: { project: string; table: Table }) {
  const { state, problem, pipeline } = table;
  if (state === 'paused' && pipeline) {
    return (
      <span>
        Turn on its pipeline,{' '}
        <TextLink to={pipelinePath(project, pipeline.key)}>{pipeline.name}</TextLink>
      </span>
    );
  }
  if (state !== 'stopped') return null;
  return <span style={{ color: '#8A0031' }}>{problem ?? 'The run did not finish.'}</span>;
}

/** From bronze to silver of the same table. */
function Arrow({ row, isOn }: { row: number; isOn: boolean }) {
  const [css] = useStyletron();
  return (
    <svg
      aria-hidden
      viewBox="0 0 40 20"
      className={css({
        gridColumn: 2,
        gridRow: row + 1,
        alignSelf: 'center',
        width: '40px',
        height: '20px',
        [NARROW]: { display: 'none' },
      })}
    >
      <path
        d="M6 10H33M28 5l5 5-5 5"
        fill="none"
        stroke={WIRE}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={isOn ? undefined : '4 5'}
      />
    </svg>
  );
}

/** From each clean table to those of gold that are made from it. */
function Wires({ uploaded, gold, rows }: { uploaded: Table[]; gold: Table[]; rows: number }) {
  const [css] = useStyletron();
  // Every row is one unit tall here, and the drawing is stretched over all of them.
  const middle = (row: number) => row * 100 + 50;
  return (
    <div
      className={css({
        position: 'relative', // the drawing never decides how tall the rows are
        gridColumn: 4,
        gridRow: `1 / span ${rows}`,
        [NARROW]: { display: 'none' },
      })}
    >
      <svg
        aria-hidden
        viewBox={`0 0 100 ${rows * 100}`}
        preserveAspectRatio="none"
        className={css({ position: 'absolute', inset: 0, width: '100%', height: '100%' })}
      >
        {gold.flatMap((table, to) =>
          table.sources.map(({ key }) => {
            const from = uploaded.findIndex((one) => one.key === key);
            if (from < 0) return null;
            const [y1, y2] = [middle(from), middle(to)];
            return (
              <path
                key={`${key}/${table.key}`}
                d={`M8 ${y1}C50 ${y1} 50 ${y2} 92 ${y2}`}
                fill="none"
                stroke={WIRE}
                strokeWidth="1.8"
                strokeDasharray={table.levels.gold ? undefined : '4 5'}
                vectorEffect="non-scaling-stroke"
              />
            );
          })
        )}
      </svg>
    </div>
  );
}

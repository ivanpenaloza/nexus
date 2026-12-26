import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { Card, Code, INK, Segments } from '../parts';
import { clock, dayAndClock, dayOf } from '../time';
import { BarChart } from './bar-chart';
import { barLink, barWords } from './bar-words';
import { endOf, places, turnOf } from './expected';
import { timeOf } from './health';
import { HealthRow } from './health-row';
import { PlacesLegend } from './legend';
import { RunningNow, WaitingNow } from './now-list';
import {
  CAPTION,
  CHART,
  LEFT,
  LINK,
  NARROW,
  PAIRED_CHART,
  PAIRED_ROW,
  RIGHT,
  ROW,
  TITLE,
} from './styles';
import { NowLine, TimeAxis } from './time-line';
import {
  blockBars,
  mostInUse,
  ms,
  placed,
  position,
  runBars,
  spanFrom,
  startsOf,
} from './timeline';

import type { Engine } from '../types';
import type { Span } from './timeline';

/** The places and the health of every part over the same time, and how each stands now. */
export function PlacesCard({ engine }: { engine: Engine }) {
  const [css] = useStyletron();
  const [isLong, setIsLong] = useState(false);
  const [pressed, setPressed] = useState<string>();
  const [pointed, setPointed] = useState<string>();
  const now = ms(engine.now);
  const isSilent = engine.state === 'down';
  const seen = isSilent && engine.since ? Math.min(now, ms(engine.since)) : now;
  const { total, used, mb } = engine.places;
  const laneHeight = total > 4 ? 32 : 46;

  const blocks = blockBars(engine, seen);
  const starts = startsOf(blocks, now);
  const isRuns = isLong && starts.length > 1;
  const from = isRuns ? starts[1] : starts[0];
  const turns = isSilent ? [] : engine.waiting.map((block) => turnOf(block, engine, now));
  const ends = isSilent ? [] : engine.running.map((block) => endOf(block, now));
  const span = spanFrom(
    from,
    now,
    [...ends, ...turns.map((turn) => turn?.to ?? null)].flatMap((end) => end ?? [])
  );
  const bars = placed(isRuns ? runBars(blocks) : blocks, total);
  const shown = bars.find((bar) => bar.id === pointed) ?? bars.find((bar) => bar.id === pressed);
  const link = shown && barLink(shown);
  const inSpan = blocks.filter((bar) => bar.to >= from);
  const since = dayOf(from) === dayOf(now) ? clock(from) : dayAndClock(from, now);

  return (
    <Card label="Places and health">
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px 24px',
          padding: '14px 20px',
        })}
      >
        <div className={css({ flex: '1 1 260px', minWidth: 0 })}>
          <h2 className={css(TITLE)}>Places and health</h2>
          <p
            className={css({
              margin: '3px 0 0',
              fontSize: '14px',
              lineHeight: '22px',
              color: INK.soft,
            })}
          >
            {shown
              ? barWords(shown)
              : inSpan.length
                ? `At most ${mostInUse(inSpan)} of ${places(total)} were in use since ${since}. One place is ${mb} MB of memory.`
                : `No block has run since ${since}. One place is ${mb} MB of memory.`}{' '}
            {link && (
              <Link to={link} className={css(LINK)}>
                {shown.isRun ? 'Open the run' : 'Open the block'}
              </Link>
            )}
          </p>
        </div>
        {starts.length > 1 && (
          <Segments
            label="Time shown"
            value={isLong ? 'long' : 'short'}
            onChange={(value) => {
              setIsLong(value === 'long');
              setPressed(undefined);
            }}
            options={[
              { id: 'short', label: `Since ${labelOf(starts[0], now)}` },
              { id: 'long', label: `Since ${labelOf(starts[1], now)}` },
            ]}
          />
        )}
      </div>
      <TimeAxis
        now={now}
        span={span}
        nowWord={
          isSilent && engine.since ? `Last known, ${timeOf(engine.since, engine.now)}` : 'Now'
        }
      />
      <div className={css(ROW)}>
        <div className={css({ ...LEFT, position: 'relative' })}>
          <div className={css({ fontSize: '30px', lineHeight: '36px', fontWeight: 700 })}>
            {used} of {total}
          </div>
          <div className={css({ fontSize: '15px', lineHeight: '20px', fontWeight: 600 })}>
            {isSilent && engine.since
              ? `in use, ${timeOf(engine.since, engine.now)}`
              : 'places in use'}
          </div>
          <div className={css({ ...CAPTION, paddingTop: '6px' })}>
            Pool <Code>blocks</Code> in Airflow
          </div>
          <MemoryScale total={total} mb={mb} laneHeight={laneHeight} />
        </div>
        <BarChart
          bars={bars}
          span={span}
          now={now}
          seen={seen}
          total={total}
          laneHeight={laneHeight}
          pressed={pressed}
          onPress={(id) => setPressed(id === pressed ? undefined : id)}
          onPoint={setPointed}
        />
        <RunningNow engine={engine} />
      </div>
      <WaitingRow
        engine={engine}
        span={span}
        now={now}
        turns={turns.flatMap((turn) => turn ?? [])}
      />
      {engine.parts.map((part) => (
        <HealthRow key={part.name} part={part} engine={engine} span={span} />
      ))}
      <PlacesLegend engine={engine} bars={bars} />
    </Card>
  );
}

const labelOf = (start: number, now: number) =>
  dayOf(start) === dayOf(now) ? clock(start) : dayAndClock(start, now).replace(/^Y/, 'y');

function MemoryScale(props: { total: number; mb: number; laneHeight: number }) {
  const [css] = useStyletron();
  const { total, mb, laneHeight } = props;
  return (
    <span aria-hidden className={css({ [NARROW]: { display: 'none' } })}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={css({
            ...CAPTION,
            position: 'absolute',
            right: '8px',
            top: `${i * laneHeight + (i ? -9 : 2)}px`,
          })}
        >
          {((total - i) * mb).toLocaleString('en-US')}
          {i === 0 && ' MB'}
        </span>
      ))}
    </span>
  );
}

function WaitingRow(props: {
  engine: Engine;
  span: Span;
  now: number;
  turns: { from: number; to: number }[];
}) {
  const [css] = useStyletron();
  const { engine, span } = props;
  const count = engine.waiting.length;
  const forPlace = engine.waiting.filter((block) => block.state === 'queued').length;
  return (
    <div className={css(PAIRED_ROW)}>
      <div className={css({ ...LEFT, alignSelf: 'center' })}>
        <div className={css({ fontSize: '15px', lineHeight: '20px', fontWeight: 700 })}>
          Waiting
        </div>
        <div className={css(CAPTION)}>
          {count
            ? `${count} ${count === 1 ? 'block' : 'blocks'}, ${forPlace || 'none'} for a place`
            : 'No blocks'}
        </div>
      </div>
      <div
        className={css({
          ...CHART,
          ...PAIRED_CHART,
          minHeight: '30px',
        })}
      >
        {props.turns.map(({ from, to }) => (
          <span
            key={from}
            aria-hidden
            className={css({
              position: 'absolute',
              top: '8px',
              bottom: '8px',
              left: `${position(from, span)}%`,
              width: `${position(to, span) - position(from, span)}%`,
              minWidth: '8px',
              boxSizing: 'border-box',
              border: '1.5px dashed #6E858D',
              borderRadius: '4px',
              backgroundColor: '#EDF2F4',
            })}
          />
        ))}
        <NowLine now={props.now} span={span} />
      </div>
      <div className={css(RIGHT)}>
        <WaitingNow engine={engine} />
      </div>
    </div>
  );
}

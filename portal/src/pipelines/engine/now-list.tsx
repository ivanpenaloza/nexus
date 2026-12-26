import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { BLOCK_WORDS, Mark, MARKS, markOfBlock } from '../marks';
import { INK, LINE } from '../parts';
import { blockPath } from '../paths';
import { about, before, endOf, memory, places } from './expected';
import { timeOf } from './health';
import { CAPTION, LINK } from './styles';
import { ms } from './timeline';

import type { MarkName } from '../marks';
import type { Engine, EngineBlock } from '../types';

const keyOf = (block: EngineBlock, i: number) =>
  `${block.project}/${block.pipeline}/${block.run}/${block.block}/${i}`;

/** What holds the places now, beside the drawing. */
export function RunningNow({ engine }: { engine: Engine }) {
  const [css] = useStyletron();
  const { total, used, mb } = engine.places;
  const free = Math.max(0, total - used);
  const isSilent = engine.state === 'down';
  const now = ms(engine.now);
  return (
    <div className={css({ fontSize: '14px', lineHeight: '19px' })}>
      <div className={css({ padding: '13px 20px 13px 16px', color: INK.soft })}>
        {free ? `${places(free)} free, ${memory(free, mb)}` : 'No place is free'}
      </div>
      {engine.running.map((block, i) => {
        const end = isSilent ? null : endOf(block, now);
        const isLong = !isSilent && end === null && block.usual_seconds !== null;
        const ending =
          end !== null ? `ends about ${about(end, now)}` : isLong && 'longer than usual';
        const since = block.started_at && `Since ${timeOf(block.started_at, engine.now)}`;
        return (
          <div
            key={keyOf(block, i)}
            className={css({
              display: 'flex',
              flexDirection: 'column',
              gap: '1px',
              padding: '8px 20px 8px 16px',
              borderTop: `1px solid ${LINE}`,
              backgroundColor: isSilent ? '#EDF2F4' : MARKS.running.surface,
            })}
          >
            <BlockTitle
              block={block}
              mark={isSilent ? 'waiting' : 'running'}
              word={isSilent ? 'was running' : 'running'}
            />
            <span className={css({ fontWeight: 600 })}>
              {places(block.places)}, {memory(block.places, mb)}
            </span>
            <span className={css(CAPTION)}>{[since, ending].filter(Boolean).join(', ')}</span>
          </div>
        );
      })}
    </div>
  );
}

const MOST_SHOWN = 3;

/** What waits, and what for. */
export function WaitingNow({ engine }: { engine: Engine }) {
  const [css] = useStyletron();
  const rest = engine.waiting.length - MOST_SHOWN;
  if (!engine.waiting.length)
    return <span className={css({ color: INK.soft })}>Nothing waits.</span>;
  return (
    <div className={css({ display: 'flex', flexDirection: 'column', gap: '10px' })}>
      {engine.waiting.slice(0, MOST_SHOWN).map((block, i) => (
        <div key={keyOf(block, i)}>
          <BlockTitle block={block} mark={markOfBlock({ state: block.state, attempts: 1 })} />
          <span>
            {reason(block, engine)} Needs {places(block.places)},{' '}
            {memory(block.places, engine.places.mb)}.
          </span>
        </div>
      ))}
      {rest > 0 && <span className={css(CAPTION)}>and {rest} more</span>}
    </div>
  );
}

function reason(block: EngineBlock, engine: Engine): string {
  if (engine.state === 'down') return 'Was waiting.';
  if (block.state !== 'waiting') return `${BLOCK_WORDS[block.state]}.`;
  const names = before(block, engine).map((other) => other.title);
  if (!names.length) return 'Waits for its turn.';
  const isStopped = engine.parts.some((p) => p.name === 'scheduler' && p.state === 'down');
  return `Waits for ${names.join(' and ')}${isStopped ? ', then for the scheduler' : ''}.`;
}

function BlockTitle(props: { block: EngineBlock; mark: MarkName; word?: string }) {
  const [css] = useStyletron();
  const { project, pipeline, run, block, title, pipeline_name } = props.block;
  const isOurs = project !== null && pipeline !== null && run !== null && block !== null;
  return (
    <>
      <span
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '7px',
          fontSize: '15px',
          lineHeight: '20px',
          fontWeight: 600,
        })}
      >
        <Mark name={props.mark} />
        <span>
          {isOurs ? (
            <Link to={blockPath(project, pipeline, run, block)} className={css(LINK)}>
              {title}
            </Link>
          ) : (
            'Another project'
          )}{' '}
          {props.word}
        </span>
      </span>
      {isOurs && (
        <span className={css({ display: 'block' })}>
          {pipeline_name}, run {run}
        </span>
      )}
    </>
  );
}

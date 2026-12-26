import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { BAR_COLORS, Mark, markOfRun, MARKS } from '../marks';
import { INK } from '../parts';
import { chosenPath } from '../paths';
import { lasted, secondsOf } from '../time';
import { focusRing, LABEL } from './styles';
import { runsWords, runWords } from './words';

import type { Pipeline, RunBrief } from '../types';
import type { KeyboardEvent } from 'react';

const USUAL_HEIGHT = 34;
const FULL_HEIGHT = 46;
const STRIPES = 'repeating-linear-gradient(0deg, #0B5CAD 0 3px, #8DB8E4 3px 6px)';
const MOVES: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, Home: -99, End: 99 };

type Bar = { run: RunBrief; seconds: number | null; height: number; isCut: boolean };

/** Bars against the usual time. A run that took much longer is cut at the top. */
function barsOf({ recent, usual_seconds }: Pipeline, now: string): Bar[] {
  const seconds = recent.map((run) => run.seconds ?? secondsOf(run, now));
  const usual = usual_seconds || Math.max(1, ...seconds.map((s) => s ?? 0));
  return recent.map((run, i) => {
    const time = seconds[i];
    const height = time === null ? 0 : (time / usual) * USUAL_HEIGHT;
    return {
      run,
      seconds: time,
      height: time === null ? 0 : Math.min(FULL_HEIGHT, Math.max(3, height)),
      isCut: height > FULL_HEIGHT,
    };
  });
}

/** The last runs, each one a link; the words above them follow the pointer and the keyboard. */
export function RunBars({ pipeline, now }: { pipeline: Pipeline; now: string }) {
  const [css] = useStyletron();
  const [pointed, setPointed] = useState<number>();
  const [reached, setReached] = useState<number>();
  const bars = barsOf(pipeline, now);
  const numbers = pipeline.recent.map((run) => run.number);
  const shown = bars.find(({ run }) => run.number === pointed);
  // One stop for the Tab key: the bar reached with the arrows, at first the newest.
  const stop = reached && numbers.includes(reached) ? reached : numbers[numbers.length - 1];

  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const move = MOVES[event.key];
    if (!move) return;
    event.preventDefault();
    const index = Math.min(numbers.length - 1, Math.max(0, numbers.indexOf(stop) + move));
    setReached(numbers[index]);
    event.currentTarget.querySelectorAll('a')[index]?.focus();
  };

  return (
    <div>
      <span
        className={css({
          ...LABEL,
          color: shown ? INK.strong : INK.faint,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        })}
      >
        {shown ? runWords(shown.run, shown.seconds) : runsWords(pipeline)}
      </span>
      <div
        role="group"
        aria-label={`${runsWords(pipeline)} of ${pipeline.name}, the newest on the right`}
        onKeyDown={handleKey}
        onMouseLeave={() => setPointed(undefined)}
        className={css({
          position: 'relative',
          display: 'flex',
          justifyContent: 'flex-end',
          height: `${FULL_HEIGHT}px`,
          borderBottom: '1px solid #C5D8DE',
        })}
      >
        {pipeline.usual_seconds !== null && bars.length > 0 && (
          <span
            aria-hidden
            className={css({
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: `${USUAL_HEIGHT}px`,
              zIndex: 1,
              borderTop: `1.5px dashed ${INK.faint}`,
              opacity: 0.75,
              pointerEvents: 'none',
            })}
          />
        )}
        {bars.map((bar) => (
          <Link
            key={bar.run.number}
            to={chosenPath(pipeline.project, pipeline.key, bar.run.number)}
            tabIndex={bar.run.number === stop ? 0 : -1}
            aria-label={runWords(bar.run, bar.seconds)}
            onMouseEnter={() => setPointed(bar.run.number)}
            onFocus={() => setPointed(bar.run.number)}
            onBlur={() => setPointed(undefined)}
            className={css({
              position: 'relative',
              flex: '0 1 24px',
              minWidth: 0,
              borderRadius: '4px 4px 0 0',
              ':hover': { backgroundColor: '#DDEBEF' },
              ':focus-visible': { ...focusRing, outlineOffset: 0, zIndex: 2 },
            })}
          >
            <OneBar bar={bar} />
          </Link>
        ))}
      </div>
    </div>
  );
}

function OneBar({ bar: { run, height, isCut } }: { bar: Bar }) {
  const [css] = useStyletron();
  const mark = markOfRun(run);
  const isOdd = run.state !== 'succeeded' && run.state !== 'stopped';
  const isMarked = isOdd && run.state !== 'running';
  const base = { position: 'absolute', bottom: 0, left: '4px', right: '4px' } as const;
  return (
    <>
      {isOdd && (
        <span
          className={css({
            ...base,
            height: `${USUAL_HEIGHT}px`,
            borderRadius: '3px 3px 0 0',
            backgroundColor: MARKS[mark].surface,
          })}
        />
      )}
      <span
        className={css({
          ...base,
          height: `${height.toFixed(1)}px`,
          borderRadius: '3px 3px 0 0',
          background: run.state === 'running' ? STRIPES : BAR_COLORS[run.state],
        })}
      />
      {isCut && (
        <span
          className={css({
            position: 'absolute',
            left: '2px',
            right: '2px',
            top: '5px',
            height: '2px',
            backgroundColor: '#FFFFFF',
            transform: 'rotate(-12deg)',
          })}
        />
      )}
      {isMarked && (
        <span
          className={css({ position: 'absolute', left: '50%', bottom: '9px', marginLeft: '-7px' })}
        >
          <Mark name={mark} size={14} />
        </span>
      )}
    </>
  );
}

/** The same as a small picture, for the table. */
export function RunPicture({ pipeline, now }: { pipeline: Pipeline; now: string }) {
  const bars = barsOf(pipeline, now);
  const last = bars[bars.length - 1];
  const usual = pipeline.usual_seconds;
  const words = [
    runsWords(pipeline),
    last && runWords(last.run, last.seconds),
    usual !== null && `Usually ${lasted(usual)}`,
  ];
  return (
    <svg
      role="img"
      aria-label={words.filter(Boolean).join('. ')}
      width="112"
      height="36"
      viewBox="0 0 112 36"
      style={{ display: 'block' }}
    >
      <line x1="0" x2="112" y1="35.5" y2="35.5" stroke="#C5D8DE" />
      {bars.map(({ run, height }, i) => {
        const tall = run.state === 'missed' ? 4 : height * 0.75;
        return (
          <rect
            key={run.number}
            x={(14 - bars.length + i) * 8 + 1}
            y={35 - tall}
            width="6"
            height={tall}
            rx="1.5"
            fill={run.state === 'missed' ? '#E3A3B7' : BAR_COLORS[run.state]}
          />
        );
      })}
    </svg>
  );
}

const KEYS = [
  { word: 'Finished', color: BAR_COLORS.succeeded },
  { word: 'Running', color: STRIPES },
  { word: 'Failed', color: BAR_COLORS.failed },
];

export function BarsLegend({ withUsual }: { withUsual?: boolean }) {
  const [css] = useStyletron();
  const key = { display: 'inline-flex', alignItems: 'center', gap: '7px' } as const;
  return (
    <div
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        gap: '8px 32px',
        paddingTop: '14px',
        fontSize: '13px',
        lineHeight: '20px',
        color: INK.soft,
      })}
    >
      <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '6px 20px' })}>
        <span>One bar is one run. Its height is how long it took.</span>
        {KEYS.map(({ word, color }) => (
          <span key={word} className={css(key)}>
            <span
              className={css({
                width: '9px',
                height: '14px',
                borderRadius: '2px',
                background: color,
              })}
            />
            {word}
          </span>
        ))}
        {withUsual && (
          <span className={css(key)}>
            <span className={css({ width: '20px', borderTop: `1.5px dashed ${INK.faint}` })} />
            Usual time
          </span>
        )}
      </div>
      <span>Airflow runs the pipelines and calls each one a Dag.</span>
    </div>
  );
}

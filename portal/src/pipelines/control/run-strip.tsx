import { useEffect, useRef } from 'react';
import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { useNow } from '../hooks';
import { BAR_COLORS, Mark, markOfRun, RUN_WORDS } from '../marks';
import { INK } from '../parts';
import { lasted, secondsOf, shortDay } from '../time';
import { lowerFirst } from './words';

import type { KeyboardEvent } from 'react';
import type { RunBrief } from '../types';

const HEIGHT = 42;

/** One bar for each run, as high as the time it took, to choose which run the card shows. */
export function RunStrip(props: {
  runs: RunBrief[];
  chosen: number;
  onChoose: (run: number) => void;
}) {
  const [css] = useStyletron();
  const strip = useRef<HTMLDivElement>(null);
  const { runs, chosen, onChoose } = props;
  const now = useNow(runs.some((run) => run.state === 'running'));
  const lengths = runs.map((run) => run.seconds ?? secondsOf(run, now) ?? 0);
  const longest = Math.max(1, ...lengths);

  // Keeps the chosen run in sight; only the strip scrolls, never the page.
  useEffect(() => {
    const bar = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (strip.current && bar) {
      const { offsetLeft, clientWidth } = strip.current;
      strip.current.scrollLeft = bar.offsetLeft - offsetLeft - clientWidth / 2;
    }
  }, [chosen, runs.length]);

  const handleKey = (event: KeyboardEvent, index: number) => {
    const last = runs.length - 1;
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[event.key];
    if (next === undefined || !runs[next]) return;
    event.preventDefault();
    onChoose(runs[next].number);
    strip.current?.querySelectorAll('button')[next].focus();
  };

  const chosenIndex = runs.findIndex((run) => run.number === chosen);
  return (
    <div
      ref={strip}
      role="group"
      aria-label="Runs, oldest first. The arrow keys move between them."
      className={css({ display: 'flex', overflowX: 'auto', minWidth: 0, padding: '3px' })}
    >
      {runs.map((run, i) => {
        const isChosen = run.number === chosen;
        const mark = markOfRun(run);
        const words = [
          `Run ${run.number}, ${shortDay(run.as_of)}`,
          mark === 'late' ? 'finished late' : lowerFirst(RUN_WORDS[run.state]),
          run.seconds !== null ? lasted(run.seconds) : '',
        ].filter(Boolean);
        return (
          <button
            key={run.number}
            type="button"
            aria-pressed={isChosen}
            aria-label={words.join(', ')}
            title={words.join(', ')}
            tabIndex={i === (chosenIndex < 0 ? runs.length - 1 : chosenIndex) ? 0 : -1}
            onClick={() => onChoose(run.number)}
            onKeyDown={(event) => handleKey(event, i)}
            className={css({
              display: 'flex',
              flexDirection: 'column',
              flexShrink: 0,
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '3px',
              boxSizing: 'border-box',
              width: '24px',
              height: '82px',
              padding: '0 0 3px',
              border: 0,
              borderRadius: '7px',
              backgroundColor: isChosen ? '#E1EFF1' : 'transparent',
              boxShadow: isChosen ? `inset 0 0 0 2px ${NEXUS_PALETTE.teal600}` : 'none',
              color: INK.strong,
              fontFamily: 'inherit',
              fontSize: '13px',
              lineHeight: '16px',
              fontWeight: isChosen ? 700 : 400,
              fontVariantNumeric: 'tabular-nums',
              cursor: 'pointer',
              ':hover': {
                boxShadow: `inset 0 0 0 2px ${isChosen ? NEXUS_PALETTE.teal600 : '#A9C6CE'}`,
              },
              ':focus-visible': {
                outline: `3px solid ${NEXUS_PALETTE.teal500}`,
                outlineOffset: '-1px',
              },
            })}
          >
            {(mark === 'late' || mark === 'missed') && <Mark name={mark} size={12} />}
            <span
              style={{
                width: 14,
                height: run.started_at ? Math.max(4, (lengths[i] / longest) * HEIGHT) : 0,
                borderRadius: '2px 2px 0 0',
                backgroundColor: BAR_COLORS[run.state],
              }}
            />
            {Number(run.as_of.slice(8))}
          </button>
        );
      })}
    </div>
  );
}

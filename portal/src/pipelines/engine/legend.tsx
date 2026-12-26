import { useStyletron } from 'baseui';

import { BAR_COLORS } from '../marks';
import { ms } from './timeline';
import { HEALTHY } from './health-row';
import { CAPTION, EXPECTED, RED_DASHES, UNKNOWN, WIDE } from './styles';

import type { Engine } from '../types';
import type { Bar } from './timeline';

/** The colours that are in the drawing now. */
export function PlacesLegend({ engine, bars }: { engine: Engine; bars: Bar[] }) {
  const [css] = useStyletron();
  const has = (...states: Bar['state'][]) => bars.some((bar) => states.includes(bar.state));
  const isDown = engine.parts.some((part) => part.history.some((step) => step.state === 'down'));
  const keys = [
    has('succeeded') && { word: 'Finished', color: BAR_COLORS.succeeded },
    has('running') && {
      word: 'Running',
      color: BAR_COLORS.running,
    },
    has('failed', 'retrying') && { word: 'Failed', color: BAR_COLORS.failed },
    engine.state === 'down'
      ? { word: 'Not known', color: UNKNOWN }
      : bars.some((bar) => (bar.expected ?? 0) > ms(engine.now)) && {
          word: 'Expected',
          color: EXPECTED,
        },
    { word: 'Healthy', color: HEALTHY },
    isDown && { word: 'Stopped or no answer', color: RED_DASHES },
  ];
  return (
    <div
      className={css({
        ...CAPTION,
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px 22px',
        padding: '12px 20px',
        borderTop: '1px solid #DAE9EE',
      })}
    >
      {keys.map(
        (key) =>
          key && (
            <span
              key={key.word}
              className={css({ display: 'inline-flex', alignItems: 'center', gap: '7px' })}
            >
              <span
                className={css({
                  width: '14px',
                  height: '12px',
                  borderRadius: '3px',
                  background: key.color,
                })}
              />
              {key.word}
            </span>
          )
      )}
      <span className={css({ [WIDE]: { marginLeft: 'auto' } })}>
        Triggerer: not installed, because no block needs it.
      </span>
    </div>
  );
}

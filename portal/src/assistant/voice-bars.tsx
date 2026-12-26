import { useSyncExternalStore } from 'react';
import { useStyletron } from 'baseui';

import type { Levels } from './voice';

const LOWEST = 4;
const HIGHEST = 26;

/**
 * The voice of the person, as it is heard. The bars are still dots until somebody speaks, so
 * their movement always means that Nexus is hearing them.
 */
export function VoiceBars({ levels }: { levels: Levels }) {
  const [css] = useStyletron();
  const heard = useSyncExternalStore(levels.watch, levels.read);
  const isSpeaking = heard.some((level) => level > 0);
  return (
    <span
      aria-hidden="true"
      data-voice={isSpeaking ? 'speaking' : 'quiet'}
      className={css({
        display: 'inline-flex',
        alignItems: 'center',
        gap: '3px',
        height: '44px',
        padding: '0 6px',
      })}
    >
      {heard.map((level, index) => (
        <i
          key={index}
          style={{ height: `${Math.round(LOWEST + level * (HIGHEST - LOWEST))}px` }}
          className={css({
            width: '4px',
            borderRadius: '2px',
            backgroundColor: isSpeaking ? '#FF1B44' : '#8AA6AE',
            transitionProperty: 'height',
            transitionDuration: '.06s',
            '@media (prefers-reduced-motion: reduce)': {
              height: `${LOWEST * 2}px !important`,
              transitionDuration: '0s',
            },
          })}
        />
      ))}
    </span>
  );
}

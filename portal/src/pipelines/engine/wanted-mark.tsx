import { MarkedWord } from '../marks';

import type { Engine } from '../types';

type State = Engine['pipelines'][number]['in_engine'];

/** On and paused with the discs people know from players. */
export function WantedMark({ wanted }: { wanted: State }) {
  if (wanted === 'missing') return <MarkedWord name="waiting" word="Not there yet" />;
  const isPaused = wanted === 'paused';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600 }}>
      <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" style={{ display: 'block' }}>
        {isPaused ? (
          <g fill="none" stroke="#6E858D" strokeWidth="2" strokeLinecap="round">
            <circle cx="8" cy="8" r="6" />
            <path d="M6.5 6v4M9.5 6v4" strokeWidth="1.6" />
          </g>
        ) : (
          <>
            <circle cx="8" cy="8" r="7" fill={wanted === 'pausing' ? '#A87200' : '#00707F'} />
            <path d="M6.6 5.4v5.2l4-2.6Z" fill="#FFFFFF" />
          </>
        )}
      </svg>
      {isPaused ? 'Paused' : wanted === 'pausing' ? 'Pausing' : 'On'}
    </span>
  );
}

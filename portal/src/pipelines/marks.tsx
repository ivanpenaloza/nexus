import type { BlockState, RunBrief, RunState } from './types';

/** Every state has a colour, a shape and a word, so none depends on colour alone. */
export type MarkName =
  | 'finished'
  | 'running'
  | 'waiting'
  | 'failed'
  | 'not_run'
  | 'stopped'
  | 'retrying'
  | 'again'
  | 'late'
  | 'missed'
  | 'warning';

type Drawing = {
  word: string;
  shape: string;
  sign?: string;
  fill?: string;
  line?: string;
  /** For words beside the mark. */
  ink: string;
  surface: string;
};

const DISC = 'M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1Z';
const RING = 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2Z';
const OCTAGON = 'M5.1 1h5.8L15 5.1v5.8L10.9 15H5.1L1 10.9V5.1Z';
const TURN = 'M13.5 8A5.5 5.5 0 1 1 11.6 3.8M12 1v3.2H8.8';

export const MARKS: Record<MarkName, Drawing> = {
  finished: {
    word: 'Finished',
    shape: DISC,
    sign: 'M5 8.2l2.2 2.2L11.2 6',
    fill: '#1B8A5A',
    ink: '#0F5C3B',
    surface: '#E6F4ED',
  },
  running: {
    word: 'Running',
    shape: 'M8 2a6 6 0 1 1-6 6',
    line: '#0B5CAD',
    ink: '#0A4C90',
    surface: '#E6F0FA',
  },
  waiting: { word: 'Waiting', shape: RING, line: '#6E858D', ink: '#4A6A73', surface: '#EDF2F4' },
  failed: {
    word: 'Failed',
    shape: OCTAGON,
    sign: 'M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4',
    fill: '#A3003A',
    ink: '#8A0031',
    surface: '#FCE8EE',
  },
  not_run: {
    word: 'Did not run',
    shape: `${RING}M5 8h6`,
    line: '#6E858D',
    ink: '#4A6A73',
    surface: '#EDF2F4',
  },
  stopped: {
    word: 'Stopped',
    shape: 'M3 3h10v10H3Z',
    fill: '#6E858D',
    ink: '#4A6A73',
    surface: '#EDF2F4',
  },
  retrying: {
    word: 'Waiting to try again',
    shape: TURN,
    line: '#C48500',
    ink: '#6B4700',
    surface: '#FDF3DC',
  },
  again: {
    word: 'Finished on another try',
    shape: TURN,
    line: '#9A6700',
    ink: '#6B4700',
    surface: '#FBE7B8',
  },
  late: {
    word: 'Late',
    shape: DISC,
    sign: 'M8 4.4V8.2l2.5 1.5',
    fill: '#A87200',
    ink: '#6B4700',
    surface: '#FBE7B8',
  },
  missed: { word: 'Missed', shape: OCTAGON, line: '#A3003A', ink: '#8A0031', surface: '#FCE8EE' },
  warning: {
    word: 'Look at this',
    shape: 'M8 1.6L15 14H1Z',
    sign: 'M8 6v3.6M8 12v.1',
    fill: '#C48500',
    ink: '#6B4700',
    surface: '#FDF3DC',
  },
};

/** The mark alone. Give it a `label` when no word stands beside it. */
export function Mark({
  name,
  size = 16,
  label,
}: {
  name: MarkName;
  size?: number;
  label?: string;
}) {
  const { shape, sign, fill, line } = MARKS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ flexShrink: 0, display: 'block' }}
    >
      <path
        d={shape}
        fill={fill ?? 'none'}
        stroke={line ?? 'none'}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {name === 'running' && (
          <animateTransform
            attributeName="transform"
            type="rotate"
            from="0 8 8"
            to="360 8 8"
            dur="1.2s"
            repeatCount="indefinite"
          />
        )}
      </path>
      {sign && (
        <path
          d={sign}
          fill="none"
          stroke="#FFFFFF"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

/** A mark with its word, coloured the same. */
export function MarkedWord({ name, word }: { name: MarkName; word?: string }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        fontWeight: 600,
        color: MARKS[name].ink,
      }}
    >
      <Mark name={name} />
      {word ?? MARKS[name].word}
    </span>
  );
}

/** The same in a rounded surface, for titles. */
export function StatePill({ name, word }: { name: MarkName; word?: string }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        padding: '5px 12px 5px 9px',
        borderRadius: 999,
        fontSize: 14,
        lineHeight: '20px',
        fontWeight: 700,
        letterSpacing: 0,
        backgroundColor: MARKS[name].surface,
        color: MARKS[name].ink,
      }}
    >
      <Mark name={name} />
      {word ?? MARKS[name].word}
    </span>
  );
}

const OF_RUN: Record<RunState, MarkName> = {
  requested: 'waiting',
  queued: 'waiting',
  running: 'running',
  succeeded: 'finished',
  failed: 'failed',
  stopped: 'stopped',
  missed: 'missed',
};
const OF_BLOCK: Record<BlockState, MarkName> = {
  waiting: 'waiting',
  queued: 'waiting',
  running: 'running',
  retrying: 'retrying',
  succeeded: 'finished',
  failed: 'failed',
  stopped: 'stopped',
  skipped: 'not_run',
  not_run: 'not_run',
};

/** A finished run that ended after its limit is marked as late; a failed one is only failed. */
export const markOfRun = (run: Pick<RunBrief, 'state' | 'is_late'>): MarkName =>
  run.state === 'succeeded' && run.is_late ? 'late' : OF_RUN[run.state];

export const markOfBlock = (block: { state: BlockState; attempts: number }): MarkName =>
  block.state === 'succeeded' && block.attempts > 1 ? 'again' : OF_BLOCK[block.state];

export const RUN_WORDS: Record<RunState, string> = {
  requested: 'Asked for',
  queued: 'Waiting for its turn',
  running: 'Running',
  succeeded: 'Finished',
  failed: 'Failed',
  stopped: 'Stopped',
  missed: 'Missed',
};
export const BLOCK_WORDS: Record<BlockState, string> = {
  waiting: 'Waiting',
  queued: 'Waiting for a place',
  running: 'Running',
  retrying: 'Waiting to try again',
  succeeded: 'Finished',
  failed: 'Failed',
  stopped: 'Stopped',
  skipped: 'Skipped',
  not_run: 'Did not run',
};

/** Bars of time: teal for what finished, blue for what runs, red for what failed. */
export const BAR_COLORS: Record<RunState, string> = {
  requested: '#B9CDD3',
  queued: '#B9CDD3',
  running: '#0B5CAD',
  succeeded: '#00707F',
  failed: '#A3003A',
  stopped: '#6E858D',
  missed: 'transparent',
};

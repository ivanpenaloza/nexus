import { useStyletron } from 'baseui';

import { BAR_COLORS } from '../marks';
import { INK } from '../parts';
import { shortDay } from '../time';
import { CHOSEN, NAME_WIDTH } from './grid-bars';
import { isOutside, limitText, metricText } from './words';

import type { PipelineDetail, RunRow } from '../types';

const HEIGHT = 46;

/** One number of every run, as dots, with its limits as lines. */
export function GridTrack(props: {
  track: PipelineDetail['tracks'][number];
  runs: RunRow[];
  cell: number;
  chosen?: number;
  /** The run whose value is written. */
  pointed?: number;
}) {
  const [css] = useStyletron();
  const { track, runs, cell, chosen } = props;
  const values = runs.flatMap((run, index) => {
    const value = run.tracks[track.name];
    return typeof value === 'number' ? [{ run, index, value }] : [];
  });
  if (!values.length) return null;
  const width = runs.length * cell;
  const limits = [track.at_least, track.at_most].filter((limit) => limit !== null);
  const all = [...values.map(({ value }) => value), ...limits];
  const [low, high] = [Math.min(...all), Math.max(...all)];
  // Room for the words of a limit, over the upper one and under the lower one.
  const top = track.at_most === null ? 7 : 19;
  const bottom = track.at_least === null ? HEIGHT - 7 : HEIGHT - 18;
  const y = (value: number) =>
    high === low ? (top + bottom) / 2 : bottom - ((value - low) / (high - low)) * (bottom - top);
  const written = values.find(({ run }) => run.number === props.pointed);
  const newest = values[values.length - 1];
  const shown = props.pointed === undefined ? newest : written;
  const chosenAt = runs.findIndex((run) => run.number === chosen);
  const text = (value: number) => metricText(value, track.unit);

  return (
    <div className={css({ display: 'flex', width: 'max-content', marginBottom: '5px' })}>
      <div
        className={css({
          position: 'sticky',
          left: 0,
          zIndex: 1,
          flex: 'none',
          boxSizing: 'border-box',
          width: `${NAME_WIDTH}px`,
          height: `${HEIGHT}px`,
          padding: '5px 4px 0 20px',
          backgroundColor: '#FFFFFF',
          fontSize: '14px',
          lineHeight: '18px',
          fontWeight: 600,
          color: INK.strong,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        })}
        title={track.label}
      >
        {track.label}
        <br />
        <span className={css({ fontSize: '13px', fontWeight: 500, color: INK.soft })}>
          {shown ? `${text(shown.value)} on ${shortDay(shown.run.as_of)}` : 'No value'}
        </span>
      </div>
      <svg
        role="img"
        aria-label={`${track.label} in each run, from ${text(Math.min(...values.map((v) => v.value)))} to ${text(Math.max(...values.map((v) => v.value)))}. ${limitText(track)}`}
        width={width}
        height={HEIGHT}
        style={{ overflow: 'visible', fontSize: 13 }}
      >
        {chosenAt >= 0 && <rect x={chosenAt * cell} width={cell} height={HEIGHT} fill={CHOSEN} />}
        {limits.map((limit) => (
          <line
            key={limit}
            x2={width}
            y1={y(limit)}
            y2={y(limit)}
            stroke={INK.strong}
            strokeDasharray="3 3"
          />
        ))}
        {values.map(({ run, index, value }) => {
          const isShown = run === shown?.run;
          return (
            <circle
              key={run.number}
              cx={index * cell + cell / 2}
              cy={y(value)}
              r={isShown ? 4.5 : 3}
              fill={isOutside(value, track) ? BAR_COLORS.failed : isShown ? '#003746' : '#00707F'}
            />
          );
        })}
        {[
          { limit: track.at_most, word: 'At most', dy: -5 },
          { limit: track.at_least, word: 'At least', dy: 14 },
        ].map(
          ({ limit, word, dy }) =>
            limit !== null && (
              <text
                key={word}
                x={width}
                y={y(limit) + dy}
                textAnchor="end"
                fill={INK.soft}
                stroke="#FFFFFF"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {word} {text(limit)}
              </text>
            )
        )}
      </svg>
    </div>
  );
}

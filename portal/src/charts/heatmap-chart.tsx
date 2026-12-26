import { useStyletron } from 'baseui';

import { formatCount } from '../components/format';
import { isDarkStep, scale } from '../theme/chart-colors';
import { CHART_HEIGHT } from './plot';

import type { HeatmapChart as HeatmapSpec } from '../api/types';

const NOTE_HEIGHT = 28;
const LOWEST_ROW = 44;
/** Up to this many classes there is room for the share under each count. */
const MOST_WITH_SHARE = 6;
const MOST_WITH_BIG_NUMBERS = 3;

/**
 * A grid of counts that fills its card, each cell shaded by its share of its row. It is as
 * tall as the other charts, and taller when it has many classes.
 */
export function HeatmapChart({ chart }: { chart: HeatmapSpec }) {
  const [css, theme] = useStyletron();
  const classes = chart.x_labels.length;
  const hasShare = classes <= MOST_WITH_SHARE;
  const isBig = classes <= MOST_WITH_BIG_NUMBERS;
  const padding = hasShare ? theme.sizing.scale200 : theme.sizing.scale0;
  const count = isBig
    ? theme.typography.HeadingSmall
    : hasShare
      ? theme.typography.LabelMedium
      : theme.typography.LabelSmall;
  const axis = { ...theme.typography.LabelSmall, color: theme.colors.contentSecondary };
  const label = {
    ...(isBig ? theme.typography.LabelLarge : theme.typography.LabelSmall),
    padding,
    whiteSpace: 'nowrap' as const,
  };
  return (
    <>
      <div className={css({ overflowX: 'auto' })}>
        <table
          className={css({
            width: '100%',
            height: `${CHART_HEIGHT - NOTE_HEIGHT}px`,
            borderCollapse: 'separate',
            borderSpacing: hasShare ? '4px' : '2px',
          })}
        >
          <caption className={css({ position: 'absolute', left: '-10000px' })}>
            {chart.title}
          </caption>
          <thead>
            <tr>
              <td colSpan={2} />
              <th
                className={css({ ...axis, textAlign: 'center' })}
                colSpan={classes}
                scope="colgroup"
              >
                {chart.x_axis}
              </th>
            </tr>
            <tr>
              <td colSpan={2} />
              {chart.x_labels.map((name) => (
                <th key={name} className={css({ ...label, textAlign: 'center' })} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {chart.values.map((row, rowIndex) => {
              const total = row.reduce((sum, value) => sum + value, 0) || 1;
              const observed = chart.y_labels[rowIndex];
              return (
                <tr key={observed}>
                  {rowIndex === 0 && (
                    <th
                      className={css({ ...axis, width: '24px', padding: 0 })}
                      rowSpan={chart.values.length}
                      scope="rowgroup"
                    >
                      <span
                        className={css({
                          writingMode: 'vertical-rl',
                          transform: 'rotate(180deg)',
                          whiteSpace: 'nowrap',
                        })}
                      >
                        {chart.y_axis}
                      </span>
                    </th>
                  )}
                  <th className={css({ ...label, width: '1px', textAlign: 'right' })} scope="row">
                    {observed}
                  </th>
                  {row.map((value, columnIndex) => {
                    const share = value / total;
                    const percent = `${(share * 100).toFixed(1)}%`;
                    return (
                      <td
                        key={chart.x_labels[columnIndex]}
                        title={`${percent} of observed ${observed}`}
                        className={css({
                          width: `${100 / classes}%`,
                          minWidth: '44px',
                          height: `${LOWEST_ROW}px`,
                          padding,
                          borderRadius: '8px',
                          textAlign: 'center',
                          fontVariantNumeric: 'tabular-nums',
                          backgroundColor: scale(share),
                          color: isDarkStep(share) ? '#FFFFFF' : '#000000',
                        })}
                      >
                        <div className={css(count)}>{formatCount(value)}</div>
                        {hasShare && (
                          <div className={css(theme.typography.ParagraphSmall)}>{percent}</div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p
        className={css({
          ...theme.typography.ParagraphXSmall,
          margin: 0,
          paddingTop: theme.sizing.scale300,
          color: theme.colors.contentSecondary,
        })}
      >
        {hasShare
          ? 'Each percentage is a share of its row.'
          : 'The darker the cell, the bigger its share of the row.'}
      </p>
    </>
  );
}

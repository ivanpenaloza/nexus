import { useStyletron } from 'baseui';

import { formatCount } from '../components/format';
import { isDarkStep, scale } from '../theme/chart-colors';

import type { HeatmapChart as HeatmapSpec } from '../api/types';

/** A grid of counts, each cell shaded by its share of its row. The numbers are always shown. */
export function HeatmapChart({ chart }: { chart: HeatmapSpec }) {
  const [css, theme] = useStyletron();
  const cell = {
    padding: theme.sizing.scale400,
    textAlign: 'center' as const,
    border: `2px solid ${theme.colors.backgroundPrimary}`,
    fontVariantNumeric: 'tabular-nums',
  };
  const header = { ...cell, ...theme.typography.LabelSmall, color: theme.colors.contentSecondary };
  return (
    <div className={css({ overflowX: 'auto' })}>
      <table className={css({ borderCollapse: 'collapse', ...theme.typography.ParagraphSmall })}>
        <caption className={css({ position: 'absolute', left: '-10000px' })}>{chart.title}</caption>
        <thead>
          <tr>
            <th className={css(header)} scope="col">
              {chart.y_axis} ↓ / {chart.x_axis} →
            </th>
            {chart.x_labels.map((label) => (
              <th key={label} className={css(header)} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {chart.values.map((row, rowIndex) => {
            const total = row.reduce((sum, value) => sum + value, 0) || 1;
            return (
              <tr key={chart.y_labels[rowIndex]}>
                <th className={css({ ...header, textAlign: 'right' })} scope="row">
                  {chart.y_labels[rowIndex]}
                </th>
                {row.map((value, columnIndex) => {
                  const share = value / total;
                  return (
                    <td
                      key={chart.x_labels[columnIndex]}
                      title={`${(share * 100).toFixed(1)}% of observed ${chart.y_labels[rowIndex]}`}
                      className={css({
                        ...cell,
                        minWidth: '72px',
                        backgroundColor: scale(share),
                        color: isDarkStep(share) ? '#FFFFFF' : theme.colors.contentPrimary,
                        fontWeight: rowIndex === columnIndex ? 700 : 400,
                      })}
                    >
                      {formatCount(value)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

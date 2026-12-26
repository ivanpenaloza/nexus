import { useStyletron } from 'baseui';

import { Cell, Table } from '../control/ui';
import { isMet, limitText, valueText } from '../control/words';
import { Mark, MARKS } from '../marks';
import { INK, LINE } from '../parts';

import type { ReactNode } from 'react';
import type { BlockDetail, Compared, Metric, Rule } from '../types';

/** The numbers the block measured, the limits it checked, and the other version beside it. */
export function Numbers({ data }: { data: BlockDetail }) {
  const [css] = useStyletron();
  const { rules, comparison, problem } = data;
  // The drawing above already shows what was measured.
  const metrics = data.metrics.filter((metric) => metric.label !== problem?.measure);
  if (!metrics.length && !rules.length && !comparison.length) return null;
  const compared = data.comparison_with || 'the other version';
  return (
    <div
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
        padding: '16px 24px 20px',
        borderTop: `1px solid ${LINE}`,
        '@media (max-width: 760px)': { padding: '16px' },
      })}
    >
      {metrics.length > 0 && (
        <ul
          aria-label="Numbers"
          className={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
            gap: '12px 24px',
            margin: 0,
            padding: 0,
            listStyle: 'none',
          })}
        >
          {metrics.map((metric) => (
            <Number_ key={metric.name} metric={metric} />
          ))}
        </ul>
      )}
      {rules.length > 0 && (
        <Titled title={`Limits: ${rules.filter((rule) => rule.met).length} of ${rules.length} met`}>
          <Rules rules={rules} />
        </Titled>
      )}
      {comparison.length > 0 && (
        <Titled title={`Compared with ${compared}`}>
          <Comparison rows={comparison} other={compared} />
        </Titled>
      )}
    </div>
  );
}

function Titled({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 style={{ margin: 0, fontSize: 15, lineHeight: '22px' }}>{title}</h3>
      {children}
    </section>
  );
}

/** Whether a limit was met, with a mark and a word. */
function Met({ isMet: met, children }: { isMet: boolean; children: ReactNode }) {
  const name = met ? 'finished' : 'warning';
  return (
    <span style={{ display: 'flex', gap: 6, alignItems: 'center', color: MARKS[name].ink }}>
      <Mark name={name} size={14} label={met ? 'Met' : 'Not met'} />
      {children}
    </span>
  );
}

function Number_({ metric }: { metric: Metric }) {
  const met = isMet(metric);
  return (
    <li style={{ fontSize: 14, lineHeight: '20px', color: INK.soft }}>
      {metric.label}
      <strong
        style={{
          display: 'block',
          fontSize: 20,
          lineHeight: '28px',
          color: INK.strong,
          fontVariantNumeric: 'tabular-nums',
          overflowWrap: 'anywhere',
        }}
      >
        {valueText(metric.value, metric.unit)}
      </strong>
      {met === undefined ? limitText(metric) : <Met isMet={met}>{limitText(metric)}</Met>}
    </li>
  );
}

const Rules = ({ rules }: { rules: Rule[] }) => (
  <Table
    caption="Limits of this run"
    head={[{ label: 'What' }, { label: 'Value', align: 'right' }, { label: 'Limit' }]}
  >
    {rules.map((rule) => (
      <tr key={`${rule.step}/${rule.name}`}>
        <Cell isHead>{rule.label}</Cell>
        <Cell align="right">{valueText(rule.value, rule.unit)}</Cell>
        <Cell isLast>
          <Met isMet={rule.met}>{limitText(rule) || (rule.met ? 'Met' : 'Not met')}</Met>
        </Cell>
      </tr>
    ))}
  </Table>
);

/** "+1.3 points better", or how far apart they are when no side is better. */
function differenceOf({ value, baseline, unit, higher_is_better: isHigherBetter }: Compared) {
  if (value === null || baseline === null) return 'Not known';
  const gap = value - baseline;
  const sign = gap > 0 ? '+' : gap < 0 ? '−' : '';
  const size =
    unit === 'number'
      ? valueText(Math.abs(gap), 'number')
      : `${(Math.abs(gap) * 100).toFixed(1)} points`;
  if (gap === 0) return 'The same';
  if (isHigherBetter === null) return sign + size;
  return `${sign}${size}, ${gap > 0 === isHigherBetter ? 'better' : 'worse'}`;
}

const Comparison = ({ rows, other }: { rows: Compared[]; other: string }) => (
  <Table
    caption={`Compared with ${other}`}
    head={[
      { label: 'KPI' },
      { label: 'This block', align: 'right' },
      { label: other.charAt(0).toUpperCase() + other.slice(1), align: 'right' },
      { label: 'Difference' },
    ]}
  >
    {rows.map((row) => (
      <tr key={row.name}>
        <Cell isHead>{row.label}</Cell>
        <Cell align="right">{valueText(row.value, row.unit)}</Cell>
        <Cell align="right">{valueText(row.baseline, row.unit)}</Cell>
        <Cell isLast>{differenceOf(row)}</Cell>
      </tr>
    ))}
  </Table>
);

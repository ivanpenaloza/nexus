import { useStyletron } from 'baseui';

import { formatCount } from '../../components/format';
import { Status } from './marks';
import { misses, missWord } from './places';

import type { PlaceValues } from '../../api/types';
import type { MapView } from './use-map-view';

export const SCORE_COLOR = '#5DA3AE';
export const OUTCOME_COLOR = '#B25E00';

/** The KPI of a place, its records, and what was predicted beside what happened. */
export function PlaceNumbersCard(props: {
  view: MapView;
  value: number | null;
  numbers: PlaceValues | null | undefined;
  /** Shown while there are no numbers: still loading, or too few records. */
  empty: string;
}) {
  const [css] = useStyletron();
  const { view, value, numbers } = props;
  const { limit, measure } = view;
  if (!numbers) return <p className={css({ margin: 0, fontSize: '14px' })}>{props.empty}</p>;

  const isMissing = value !== null && limit !== undefined && misses(value, limit);
  const { average_score: score, average_outcome: outcome } = numbers;
  const highest = Math.max(score ?? 0, outcome ?? 0) * 1.6;
  const label = { fontSize: '13px', lineHeight: '18px', color: '#3D5C65' };
  const big = {
    fontSize: '28px',
    lineHeight: '34px',
    fontWeight: 700,
    letterSpacing: '-0.02em',
    fontVariantNumeric: 'tabular-nums',
  };

  const bar = (name: string, amount: number, color: string) => (
    <div key={name} className={css({ marginTop: '8px' })}>
      <div className={css({ display: 'flex', justifyContent: 'space-between', ...label })}>
        <span>{name}</span>
        <strong className={css({ color: '#0B2A33' })}>{view.formatScore(amount)}</strong>
      </div>
      <div className={css({ height: '8px', borderRadius: '4px', backgroundColor: '#E3ECEE' })}>
        <div
          className={css({ height: '100%', borderRadius: '4px', backgroundColor: color })}
          style={{ width: `${highest > 0 ? Math.max(0, (amount / highest) * 100) : 0}%` }}
        />
      </div>
    </div>
  );

  return (
    <div>
      <div className={css({ display: 'flex', gap: '28px' })}>
        <div>
          <div className={css(label)}>
            {view.isDifference ? `Change of ${measure.label}` : measure.label}
          </div>
          {value === null ? (
            <div className={css({ margin: '5px 0' })}>
              <Status kind="few">Too few</Status>
            </div>
          ) : (
            <div className={css(big)}>{view.format(value)}</div>
          )}
        </div>
        <div>
          <div className={css(label)}>Records</div>
          <div className={css(big)}>{formatCount(numbers.rows)}</div>
        </div>
      </div>
      {limit && value !== null && (
        <div className={css({ margin: '6px 0 2px' })}>
          <Status kind={isMissing ? 'warning' : 'good'}>
            {isMissing ? missWord(limit) : 'Meets the limit'}
          </Status>
        </div>
      )}
      {score !== null && bar('Predicted', score, SCORE_COLOR)}
      {outcome !== null && outcome !== undefined && bar('Happened', outcome, OUTCOME_COLOR)}
    </div>
  );
}

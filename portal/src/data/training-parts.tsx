import { useStyletron } from 'baseui';

import { Panel, Section } from '../components/layout';
import { INK, LINE } from '../pipelines/parts';
import { addDays } from '../pipelines/time';
import { SERIES } from '../theme/chart-colors';
import { ShareBar } from './bits';
import { counted, dayNumber, daysWords, shareWords, SPLIT_NAMES, SPLITS } from './words';

import type { Part, Split, TableDetail, TableVersion } from './types';

const COLORS: Record<Split, string> = { train: SERIES[0], validation: SERIES[1], test: SERIES[2] };

/** The three parts of a training set: what each one has, and from which days. */
export function TrainingParts({ table, version }: { table: TableDetail; version: TableVersion }) {
  const [css] = useStyletron();
  const { parts, gap, unused } = version.detail;
  if (!parts) return null;
  // A yes or no is a share; the average of anything else is only a number.
  const isShare = SPLIT_NAMES.every((name) => parts[name].outcome >= 0 && parts[name].outcome <= 1);
  return (
    <Section
      title="The three parts"
      lead={`Version ${version.number}. No customer is in two parts, and the test has the newest days.`}
    >
      <Panel>
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: '20px 32px',
            paddingBottom: '22px',
            '@media (max-width: 760px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
          })}
        >
          {SPLIT_NAMES.map((name) => (
            <OnePart
              key={name}
              name={name}
              part={parts[name]}
              of={version.rows}
              isShare={isShare}
              outcome={outcomeOf(version)}
            />
          ))}
        </div>
        <TimeLine parts={parts} gap={gap ?? 0} />
        {unused ? (
          <p
            className={css({
              margin: '16px 0 0',
              fontSize: '13px',
              lineHeight: '18px',
              color: INK.soft,
            })}
          >
            {counted(unused, 'row')} of {table.sources[0]?.name ?? 'the features'}{' '}
            {unused === 1 ? 'is' : 'are'} not used: in the gap, without an outcome yet, or of a
            customer who is in another part.
          </p>
        ) : null}
      </Panel>
    </Section>
  );
}

/** The last column is the one that says what happened. */
const outcomeOf = ({ columns }: TableVersion) => columns[columns.length - 1]?.name ?? 'the outcome';

function OnePart(props: {
  name: Split;
  part: Part;
  of: number;
  outcome: string;
  isShare: boolean;
}) {
  const [css] = useStyletron();
  const { name, part, of, outcome, isShare } = props;
  return (
    <div
      role="group"
      aria-label={SPLITS[name].name}
      className={css({ fontSize: '14px', lineHeight: '21px', color: INK.strong, minWidth: 0 })}
    >
      <h3
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          margin: 0,
          fontSize: '16px',
          lineHeight: '24px',
        })}
      >
        <span
          aria-hidden
          style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: COLORS[name] }}
        />
        {SPLITS[name].name}
      </h3>
      <div className={css({ color: INK.soft })}>{SPLITS[name].about}</div>
      <strong className={css({ display: 'block', paddingTop: '8px', fontSize: '20px' })}>
        {counted(part.rows, 'row')}
      </strong>
      <div className={css({ padding: '4px 0 6px' })}>
        <ShareBar share={of ? part.rows / of : 0} color={COLORS[name]} />
      </div>
      <div>
        {shareWords(of ? part.rows / of : 0)} of the rows, {counted(part.customers, 'customer')}
      </div>
      <div>{daysWords(part.days)}</div>
      <div className={css({ overflowWrap: 'anywhere' })}>
        {isShare ? `${shareWords(part.outcome)} with ` : `${part.outcome} is the average of `}
        {outcome}
      </div>
    </div>
  );
}

type Stretch = { name: string; days: [string, string]; color?: string };

/** From which days each part is, with the gap in which nobody knew what happened yet. */
export function TimeLine({ parts, gap }: { parts: Record<Split, Part>; gap: number }) {
  const [css] = useStyletron();
  const learnt = [parts.train.days[1], parts.validation.days[1]].sort()[1];
  const empty: [string, string] = [addDays(learnt, 1), addDays(parts.test.days[0], -1)];
  const lines: Stretch[] = [
    { name: SPLITS.train.name, days: parts.train.days, color: COLORS.train },
    { name: SPLITS.validation.name, days: parts.validation.days, color: COLORS.validation },
    ...(empty[0] <= empty[1] ? [{ name: 'Gap', days: empty }] : []),
    { name: SPLITS.test.name, days: parts.test.days, color: COLORS.test },
  ];
  const starts = lines.map(({ days }) => dayNumber(days[0]));
  const ends = lines.map(({ days }) => dayNumber(days[1]) + 1);
  const from = Math.min(...starts);
  const whole = Math.max(...ends) - from;
  return (
    <figure className={css({ margin: 0, fontSize: '14px', lineHeight: '20px' })}>
      <figcaption className={css({ paddingBottom: '10px', fontWeight: 600 })}>
        Days of each part
      </figcaption>
      <ul
        aria-label="Days of each part"
        className={css({ display: 'grid', gap: '8px', margin: 0, padding: 0, listStyle: 'none' })}
      >
        {lines.map(({ name, days, color }, i) => (
          <li
            key={name}
            className={css({
              display: 'grid',
              gridTemplateColumns: '84px minmax(0, 1fr) 210px',
              alignItems: 'center',
              gap: '12px',
              '@media (max-width: 760px)': { gridTemplateColumns: '84px minmax(0, 1fr)' },
            })}
          >
            <span>{name}</span>
            <span
              aria-hidden
              className={css({
                position: 'relative',
                display: 'block',
                height: '18px',
                borderRadius: '5px',
                backgroundColor: '#F4F8F9',
              })}
            >
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${((starts[i] - from) / whole) * 100}%`,
                  width: `${((ends[i] - starts[i]) / whole) * 100}%`,
                  minWidth: 4,
                  borderRadius: 5,
                  background:
                    color ?? `repeating-linear-gradient(135deg, ${LINE} 0 5px, #FFFFFF 5px 10px)`,
                  boxShadow: color ? 'none' : 'inset 0 0 0 1px #A9C6CE',
                }}
              />
            </span>
            <span className={css({ color: INK.soft, fontVariantNumeric: 'tabular-nums' })}>
              {daysWords(days)}
            </span>
          </li>
        ))}
      </ul>
      {gap > 0 && (
        <p
          className={css({
            margin: '12px 0 0',
            fontSize: '13px',
            lineHeight: '18px',
            color: INK.soft,
          })}
        >
          What happened is known only {counted(gap, 'day')} later, so the model learns from days
          that were already known when the test begins.
        </p>
      )}
    </figure>
  );
}

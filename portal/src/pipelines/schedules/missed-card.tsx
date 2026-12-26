import { useStyletron } from 'baseui';

import { Mark, MARKS } from '../marks';
import { Card, INK, LINE } from '../parts';
import { controlPath, pipelinePath } from '../paths';
import { clock, dayOf, longDay, shortDay } from '../time';
import { ActionLink, CardTitle, NameLink } from './bits';
import { idOf } from './day';

import type { MissedOf } from './missed';

/** Days that have no run, and the way to run them. */
export function MissedCard({ missed, whyOff }: { missed: MissedOf[]; whyOff: string | undefined }) {
  const [css] = useStyletron();
  const count = missed.reduce((sum, { days }) => sum + days.length, 0);
  if (!count) return null;
  return (
    <Card label="Missed runs">
      <div className={css({ padding: '14px 20px' })}>
        <CardTitle>{count === 1 ? '1 run was missed' : `${count} runs were missed`}</CardTitle>
        <p className={css(LEAD)}>
          When Airflow is back, it starts the latest missed run of each pipeline. Older ones stay
          missed until you run them.
        </p>
      </div>
      {missed.map((one) => (
        <MissedRow key={idOf(one.pipeline)} {...one} whyOff={whyOff} />
      ))}
    </Card>
  );
}

export const LEAD = {
  maxWidth: '900px',
  margin: '3px 0 0',
  fontSize: '14px',
  lineHeight: '20px',
  color: INK.soft,
} as const;
/** A pipeline of this card, or of the one with past days: name, what happened, words, actions. */
export const CARD_ROW = {
  display: 'grid',
  gridTemplateColumns: 'minmax(200px, 300px) minmax(80px, auto) minmax(180px, 1fr) auto',
  alignItems: 'center',
  gap: '8px 24px',
  padding: '8px 20px',
  borderTop: `1px solid ${LINE}`,
  fontSize: '14px',
  lineHeight: '20px',
  '@media (max-width: 900px)': {
    gridTemplateColumns: 'minmax(0, 1fr)',
    padding: '12px 16px',
  },
} as const;

function MissedRow({ pipeline, days, late, whyOff }: MissedOf & { whyOff: string | undefined }) {
  const [css] = useStyletron();
  const [first, last] = [days[0], days[days.length - 1]];
  const lateDay = late && dayOf(late.at);
  return (
    <div className={css(CARD_ROW)}>
      <span>
        <NameLink to={pipelinePath(pipeline.project, pipeline.key)}>{pipeline.name}</NameLink>
        <span
          className={css({
            display: 'block',
            fontSize: '13px',
            lineHeight: '18px',
            color: INK.soft,
          })}
        >
          {pipeline.project_name}
        </span>
      </span>
      <span className={css({ display: 'flex', flexWrap: 'wrap', gap: '5px' })}>
        {days.map((day) => (
          <DayMark key={day} day={day} name="missed" />
        ))}
        {lateDay && <DayMark day={lateDay} name="late" />}
      </span>
      <span>
        {days.length === 1 ? `No run on ${shortDay(first)}.` : `No run on ${days.length} days.`}
        {lateDay &&
          late.started_at &&
          ` The run of ${shortDay(lateDay)} started on ${shortDay(dayOf(late.started_at))}, ${clock(late.started_at)}.`}
      </span>
      {pipeline.role !== 'viewer' && (
        <ActionLink
          isPill
          why={whyOff}
          to={controlPath(pipeline.project, pipeline.key, { do: 'past', first, last })}
          label={`Run the missed days of ${pipeline.name}`}
        >
          {days.length === 1 ? `Run ${shortDay(first)}` : `Run ${days.length} days`}
        </ActionLink>
      )}
    </div>
  );
}

function DayMark({ day, name }: { day: string; name: 'missed' | 'late' }) {
  const [css] = useStyletron();
  const { ink, surface, word } = MARKS[name];
  const says = `${longDay(day)}, ${name === 'late' ? 'started late' : word.toLowerCase()}`;
  return (
    <span
      role="img"
      aria-label={says}
      title={says}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '4px',
        width: '36px',
        height: '42px',
        borderRadius: '8px',
        fontSize: '13px',
        lineHeight: '16px',
        fontWeight: 600,
        color: ink,
        backgroundColor: name === 'missed' ? '#FFFFFF' : surface,
        boxShadow: name === 'missed' ? 'inset 0 0 0 1px #A3003A' : 'none',
      })}
    >
      <Mark name={name} />
      {Number(day.slice(8))}
    </span>
  );
}

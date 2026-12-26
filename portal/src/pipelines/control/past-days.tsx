import { useStyletron } from 'baseui';

import { Problem } from '../../components/layout';
import { Mark, markOfRun, RUN_WORDS } from '../marks';
import { INK, LINE } from '../parts';
import { addDays, shortDay } from '../time';
import { FieldError, INPUT, Labelled, PlainButton } from './ui';
import { lowerFirst, plural } from './words';

import type { usePastPreview } from '../hooks';
import type { PastDays, PastPreview, PastWhich } from '../types';

export const MOST_DAYS = 31;

const WHICH: { id: PastWhich; label: string }[] = [
  { id: 'empty', label: 'Only days without a run' },
  { id: 'failed', label: 'Also days that failed' },
  { id: 'all', label: 'Every day' },
];

/** Why these days cannot be asked for, or nothing. */
export function rangeProblem({ first, last }: PastDays, today: string): string | undefined {
  if (!first || !last) return 'Write both days.';
  if (last > today) return `The last day cannot be after today, ${shortDay(today)}.`;
  if (first > last) return 'From must be before To.';
  if (addDays(first, MOST_DAYS - 1) < last) return `At most ${MOST_DAYS} days at once.`;
  return undefined;
}

type Preview = ReturnType<typeof usePastPreview>;

/** Which past days to run, and what each of them has now. */
export function PastDaysFields(props: {
  days: PastDays;
  today: string;
  preview: Preview;
  onChange: (days: PastDays) => void;
}) {
  const [css] = useStyletron();
  const { days, today, preview } = props;
  const problem = rangeProblem(days, today);
  const set = (part: Partial<PastDays>) => props.onChange({ ...days, ...part });
  const date = (label: string, name: 'first' | 'last') => (
    <Labelled label={label}>
      <input
        type="date"
        max={today}
        value={days[name]}
        aria-invalid={Boolean(problem)}
        onChange={(event) => set({ [name]: event.target.value })}
        className={css({ ...INPUT, width: '160px' })}
      />
    </Labelled>
  );
  return (
    <div className={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}>
      <p className={css({ margin: 0, fontSize: '15px', lineHeight: '22px', color: INK.soft })}>
        Like a backfill in Airflow, but the runs you already have are kept. At most {MOST_DAYS} days
        at once.
      </p>
      <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '12px 20px' })}>
        {date('From', 'first')}
        {date('To', 'last')}
        <Labelled label="Which days">
          <select
            value={days.which}
            onChange={(event) => set({ which: event.target.value as PastWhich })}
            className={css({ ...INPUT, width: '230px' })}
          >
            {WHICH.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </Labelled>
      </div>
      {problem && <FieldError>{problem}</FieldError>}
      {!problem && preview.error && <Problem error={preview.error} />}
      {!problem && preview.data && (
        <>
          <DayList days={preview.data.days} />
          {preview.data.count === 0 && (
            <OtherChoices preview={preview.data} which={days.which} onChoose={set} />
          )}
        </>
      )}
    </div>
  );
}

type Day = PastPreview['days'][number];

const markOf = ({ has }: Day) =>
  has ? markOfRun({ state: has.state, is_late: false }) : 'not_run';

function wordsOf(day: Day): string {
  if (day.will_run && day.has) return `a new run beside run ${day.has.number}`;
  if (day.will_run) return 'will run';
  if (!day.has) return 'no run';
  return `has run ${day.has.number}, ${lowerFirst(RUN_WORDS[day.has.state])}, left as it is`;
}

const legendOf = (day: Day) =>
  day.will_run
    ? 'Will run'
    : day.has
      ? `${RUN_WORDS[day.has.state]}, left as it is`
      : 'No run, left as it is';

/** One small tile for each day. Those that will run stand out. */
function DayList({ days }: { days: Day[] }) {
  const [css] = useStyletron();
  const legend = new Map(days.map((day) => [legendOf(day), day]));
  return (
    <>
      <ul
        aria-label="The days"
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          gap: '5px',
          margin: 0,
          padding: 0,
          listStyle: 'none',
        })}
      >
        {days.map((day, i) => {
          const isFirst = i === 0 || day.day.endsWith('-01');
          return (
            <li
              key={day.day}
              title={`${shortDay(day.day)}: ${wordsOf(day)}`}
              className={css({
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '3px',
                boxSizing: 'border-box',
                minWidth: '42px',
                height: '46px',
                padding: '0 6px',
                borderRadius: '9px',
                border: day.will_run ? '1.5px solid #00707F' : `1px solid ${LINE}`,
                backgroundColor: day.will_run ? '#E1F0F2' : '#F1F6F8',
                color: day.will_run ? INK.strong : INK.soft,
                fontSize: '13px',
                lineHeight: '15px',
                fontWeight: 600,
              })}
            >
              <DayMark day={day} />
              <span aria-hidden>{isFirst ? shortDay(day.day) : Number(day.day.slice(8))}</span>
              <span className={css({ position: 'absolute', left: '-10000px' })}>
                {shortDay(day.day)}: {wordsOf(day)}
              </span>
            </li>
          );
        })}
      </ul>
      <div
        aria-hidden
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          gap: '4px 16px',
          fontSize: '13px',
          color: INK.soft,
        })}
      >
        {[...legend].map(([word, day]) => (
          <span key={word} className={css({ display: 'flex', alignItems: 'center', gap: '6px' })}>
            <DayMark day={day} />
            {word}
          </span>
        ))}
      </div>
    </>
  );
}

/** A day that will run gets a small "play" sign; the others the mark of the run they have. */
function DayMark({ day }: { day: Day }) {
  if (!day.will_run) return <Mark name={markOf(day)} />;
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
      <path d="M4.5 2.5l8 5.5-8 5.5Z" fill="#00707F" />
    </svg>
  );
}

/** Nothing would run: offers the choices with which something would. */
function OtherChoices(props: {
  preview: PastPreview;
  which: PastWhich;
  onChoose: (part: { which: PastWhich }) => void;
}) {
  const ended = props.preview.days.filter(
    ({ has }) => has && !['requested', 'queued', 'running'].includes(has.state)
  );
  const failed = ended.filter(({ has }) => has?.state === 'failed' || has?.state === 'stopped');
  const offers = [
    { id: 'failed' as const, days: failed.length },
    { id: 'all' as const, days: ended.length },
  ].filter((offer) => offer.days > 0 && offer.id !== props.which);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {offers.map(({ id, days }) => (
        <PlainButton key={id} onClick={() => props.onChoose({ which: id })}>
          {WHICH.find((one) => one.id === id)?.label}, {plural(days, 'run')}
        </PlainButton>
      ))}
    </div>
  );
}

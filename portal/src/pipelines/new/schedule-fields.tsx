import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { INK } from '../parts';
import { ChoiceField, TextField } from './fields';

import type { ReactNode } from 'react';
import type { Checked, Repeat, ScheduleChoice } from './schedule-choice';

const REPEATS: { id: Repeat; label: string }[] = [
  { id: 'hand', label: 'Only by hand' },
  { id: 'day', label: 'Every day' },
  { id: 'week', label: 'Some days of the week' },
  { id: 'month', label: 'A day of each month' },
];
const CRON = { id: 'cron', label: 'Written as an expression' };
const WEEKDAYS = [
  [1, 'Monday'],
  [2, 'Tuesday'],
  [3, 'Wednesday'],
  [4, 'Thursday'],
  [5, 'Friday'],
  [6, 'Saturday'],
  [0, 'Sunday'],
] as const;
const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => ({ id: String(i + 1), label: `${i + 1}` }));

/** When a pipeline runs and until when it may take. All times are of the bank's time zone. */
export function ScheduleFields(props: {
  choice: ScheduleChoice;
  checked: Checked;
  /** The schedule it had can only be said with an expression. */
  withCron?: boolean;
  onChange: (choice: ScheduleChoice) => void;
}) {
  const { choice, checked } = props;
  const { repeat } = choice;
  const change = (part: Partial<ScheduleChoice>) => props.onChange({ ...choice, ...part });
  return (
    <>
      <Pair>
        <ChoiceField
          label="Runs"
          options={props.withCron ? [...REPEATS, CRON] : REPEATS}
          value={repeat}
          onChange={(id) => change({ repeat: id as Repeat })}
        />
        {repeat === 'month' && (
          <ChoiceField
            label="On day"
            options={MONTH_DAYS}
            value={String(choice.monthDay)}
            onChange={(id) => change({ monthDay: Number(id) })}
          />
        )}
      </Pair>
      {repeat === 'week' && (
        <Weekdays
          chosen={choice.weekdays}
          problem={checked.problems.weekdays}
          onChange={(weekdays) => change({ weekdays })}
        />
      )}
      {repeat === 'cron' && (
        <TextField
          label="Expression"
          caption="Minute, hour, day, month, weekday. Cron in Airflow."
          problem={checked.problems.cron}
          isCode
          value={choice.cron}
          onChange={(cron) => change({ cron })}
        />
      )}
      {repeat !== 'hand' && (
        <Pair>
          {repeat !== 'cron' && (
            <TextField
              label="Starts at"
              caption="Mexico City time"
              problem={checked.problems.at}
              value={choice.at}
              onChange={(at) => change({ at })}
            />
          )}
          <TextField
            label="Must finish by (optional)"
            caption="A run that ends later is marked as late."
            problem={checked.problems.finishBy}
            placeholder="Such as 09:30"
            value={choice.finishBy}
            onChange={(finishBy) => change({ finishBy })}
          />
        </Pair>
      )}
    </>
  );
}

function Pair({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
        gap: '0 16px',
        '@media (max-width: 500px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
      })}
    >
      {children}
    </div>
  );
}

function Weekdays(props: {
  chosen: number[];
  problem: string | undefined;
  onChange: (days: number[]) => void;
}) {
  const [css, theme] = useStyletron();
  return (
    <fieldset className={css({ margin: '0 0 16px', padding: 0, border: 0 })}>
      <legend className={css({ ...theme.typography.LabelSmall, padding: '0 0 8px' })}>
        On these days
      </legend>
      <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '6px' })}>
        {WEEKDAYS.map(([day, name]) => {
          const isOn = props.chosen.includes(day);
          return (
            <label
              key={day}
              className={css({
                position: 'relative',
                minWidth: '46px',
                padding: '8px 10px',
                boxSizing: 'border-box',
                borderRadius: '999px',
                textAlign: 'center',
                fontSize: '14px',
                lineHeight: '20px',
                fontWeight: 600,
                cursor: 'pointer',
                color: isOn ? '#FFFFFF' : INK.soft,
                backgroundColor: isOn ? NEXUS_PALETTE.teal800 : '#EDF2F4',
                ':focus-within': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
              })}
            >
              <input
                type="checkbox"
                checked={isOn}
                aria-label={name}
                onChange={() =>
                  props.onChange(
                    isOn ? props.chosen.filter((one) => one !== day) : [...props.chosen, day]
                  )
                }
                className={css({ position: 'absolute', opacity: 0 })}
              />
              {name.slice(0, 3)}
            </label>
          );
        })}
      </div>
      {props.problem && (
        <p role="alert" className={css({ margin: '8px 0 0', fontSize: '14px', color: '#8A0031' })}>
          {props.problem}
        </p>
      )}
    </fieldset>
  );
}

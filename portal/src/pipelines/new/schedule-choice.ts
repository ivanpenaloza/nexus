/** When a pipeline runs, as people choose it, and the five cron fields it stands for. */
export type Repeat = 'hand' | 'day' | 'week' | 'month' | 'cron';
export type ScheduleChoice = {
  repeat: Repeat;
  /** "09:00" */
  at: string;
  /** Days of the week, 0 for Sunday. */
  weekdays: number[];
  monthDay: number;
  /** "09:30", or empty without a limit. */
  finishBy: string;
  /** Five fields, only for what the other choices cannot say. */
  cron: string;
};

export const NEW_CHOICE: ScheduleChoice = {
  repeat: 'day',
  at: '09:00',
  weekdays: [1, 2, 3, 4, 5],
  monthDay: 1,
  finishBy: '',
  cron: '',
};

const isClock = (text: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
const minuteOf = (text: string) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
/** "9:05" is the same as "09:05". */
const tidy = (text: string) => text.trim().replace(/^(\d):/, '0$1:');

/** "1-5" or "1,3" as days; nothing when it is more than a list of days. */
function weekdaysOf(field: string): number[] | null {
  const days = new Set<number>();
  for (const part of field.split(',')) {
    const [, first, last = first] = part.match(/^([0-7])(?:-([0-7]))?$/) ?? [];
    if (first === undefined || Number(last) < Number(first)) return null;
    for (let day = Number(first); day <= Number(last); day++) days.add(day % 7);
  }
  return [...days].sort();
}

export function choiceOf(schedule: string | null, finishBy: string | null): ScheduleChoice {
  const start = { ...NEW_CHOICE, finishBy: finishBy ?? '' };
  if (!schedule) return { ...start, repeat: 'hand' };
  const asCron = { ...start, repeat: 'cron', cron: schedule } as const;
  const [minute, hour, monthDay, month, weekday, ...rest] = schedule.trim().split(/\s+/);
  const at = tidy(`${hour}:${minute?.padStart(2, '0')}`);
  if (month !== '*' || !weekday || rest.length || !isClock(at)) return asCron;
  if (monthDay === '*' && weekday === '*') return { ...start, repeat: 'day', at };
  if (monthDay === '*') {
    const weekdays = weekdaysOf(weekday);
    if (!weekdays) return asCron;
    return weekdays.length === 7
      ? { ...start, repeat: 'day', at }
      : { ...start, repeat: 'week', at, weekdays };
  }
  const isEveryMonth = /^\d+$/.test(monthDay) && Number(monthDay) >= 1 && Number(monthDay) <= 28;
  return weekday === '*' && isEveryMonth
    ? { ...start, repeat: 'month', at, monthDay: Number(monthDay) }
    : asCron;
}

export type Checked = {
  schedule: string | null;
  finish_by: string | null;
  /** What to correct, beside the field it is about. */
  problems: { at?: string; weekdays?: string; finishBy?: string; cron?: string };
  isRight: boolean;
};

/** What to save, and what still has to be corrected. */
export function checkChoice(choice: ScheduleChoice, usualSeconds: number | null = null): Checked {
  const { repeat } = choice;
  if (repeat === 'hand') return { schedule: null, finish_by: null, problems: {}, isRight: true };
  const problems: Checked['problems'] = {};
  const [at, finishBy] = [tidy(choice.at), tidy(choice.finishBy)];
  let schedule: string | null = null;

  if (repeat === 'cron') {
    schedule = choice.cron.trim().replace(/\s+/g, ' ');
    if (schedule.split(' ').length !== 5)
      problems.cron = 'It needs five fields, such as 0 9 * * *.';
  } else if (!isClock(at)) {
    problems.at = 'Write hours and minutes, such as 09:00.';
  } else {
    const time = `${Number(at.slice(3))} ${Number(at.slice(0, 2))}`;
    if (repeat === 'day') schedule = `${time} * * *`;
    else if (repeat === 'month') schedule = `${time} ${choice.monthDay} * *`;
    else if (choice.weekdays.length) schedule = `${time} * * ${[...choice.weekdays].sort()}`;
    else problems.weekdays = 'Choose at least one day.';
  }

  if (finishBy && !isClock(finishBy)) {
    problems.finishBy = 'Write hours and minutes, such as 09:30.';
  } else if (finishBy && repeat !== 'cron' && isClock(at)) {
    const allowed = minuteOf(finishBy) - minuteOf(at);
    if (allowed <= 0) problems.finishBy = 'It must finish after it starts, on the same day.';
    else if (usualSeconds !== null && allowed * 60 < usualSeconds)
      problems.finishBy = `${allowed} min is too short. A run usually takes ${Math.ceil(usualSeconds / 60)} min.`;
  }
  const isRight = Object.keys(problems).length === 0;
  return { schedule: isRight ? schedule : null, finish_by: finishBy || null, problems, isRight };
}

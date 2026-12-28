/** Times as people of the pipeline read them: in its time zone, not in that of the browser. */
export const BANK_ZONE = 'America/Mexico_City';

type Moment = string | number | Date;

const parts = (moment: Moment, options: Intl.DateTimeFormatOptions, zone: string) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone }).format(new Date(moment));

/** "09:00" */
export const clock = (moment: Moment, zone = BANK_ZONE) =>
  parts(moment, { hour: '2-digit', minute: '2-digit', hour12: false }, zone);

/** "09:00:05" */
export const clockWithSeconds = (moment: Moment, zone = BANK_ZONE) =>
  parts(moment, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }, zone);

/** The day of a moment, as "2026-12-24". */
export const dayOf = (moment: Moment, zone = BANK_ZONE) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date(moment));

/** Moves a day such as "2026-12-24" by some days. */
export function addDays(day: string, days: number): string {
  const moved = new Date(`${day}T12:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

/** Chrome writes "Sept", the only month with four letters. */
const threeLetters = (text: string) => text.replace('Sept', 'Sep');

/** "24 Dec", from a day such as "2026-12-24". */
export const shortDay = (day: string) =>
  threeLetters(parts(`${day}T12:00:00Z`, { day: 'numeric', month: 'short' }, 'UTC'));

/** "Thursday 24 December 2026" */
export const longDay = (day: string) =>
  parts(
    `${day}T12:00:00Z`,
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
    'UTC'
  ).replace(',', '');

/** "Today, 09:00", "Tomorrow, 09:00" or "1 Jan, 02:00"; with the year when it is another one. */
export function dayAndClock(moment: Moment, now: Moment = Date.now(), zone = BANK_ZONE): string {
  const [day, today] = [dayOf(moment, zone), dayOf(now, zone)];
  const near = {
    [today]: 'Today',
    [addDays(today, 1)]: 'Tomorrow',
    [addDays(today, -1)]: 'Yesterday',
  };
  const year = day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`;
  return `${near[day] ?? shortDay(day) + year}, ${clock(moment, zone)}`;
}

/** "today, 09:00", for the middle of a sentence. */
export const withinSentence = (moment: string) =>
  moment.replace(/^(Today|Tomorrow|Yesterday)/, (word) => word.toLowerCase());

/** "0.4 s": a second is too long a unit for the shortest blocks. */
const tenths = (seconds: number) => `${Math.max(0.1, seconds).toFixed(1)} s`;

/** "6 min 12 s", "57 s", "0.4 s", "1 h 4 min" */
export function lasted(seconds: number): string {
  if (seconds > 0 && seconds < 0.95) return tenths(seconds);
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) return `${whole} s`;
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  return s ? `${m} min ${s} s` : `${m} min`;
}

/** "2:10" or "0.4 s", for columns of times. */
export function minutes(seconds: number): string {
  if (seconds > 0 && seconds < 9.95 && !Number.isInteger(seconds)) return tenths(seconds);
  const whole = Math.max(0, Math.round(seconds));
  const m = Math.floor(whole / 60);
  return `${m}:${String(whole % 60).padStart(2, '0')}`;
}

/** The longest that something can take: "30 minutes", "6 hours" or "7 days". */
export function timeLimit(mins: number): string {
  if (mins >= 2880) return `${Math.round(mins / 1440)} days`;
  return mins >= 120 ? `${Math.round(mins / 60)} hours` : `${mins} minutes`;
}

/** How long something took, or has taken until now. */
export function secondsOf(
  item: { started_at: string | null; finished_at: string | null },
  now: Moment = Date.now()
): number | null {
  if (!item.started_at) return null;
  const end = item.finished_at ? new Date(item.finished_at) : new Date(now);
  return Math.max(0, (end.getTime() - new Date(item.started_at).getTime()) / 1000);
}

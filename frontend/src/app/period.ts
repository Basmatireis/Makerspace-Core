import { addCalendarDays, APP_LOCALE, dateInAppTimeZone, zonedDateTimeToISO } from './dateTime';

// The period a list is filtered by: whole days in the makerspace time zone. "All time" has no bounds at all.

const LABELS = {
  all: 'All time',
  today: 'Today',
  week: 'This week',
  month: 'This month',
  'last-month': 'Last month',
  'next-month': 'Next month',
  semester: 'This semester',
  'last-semester': 'Last semester',
  custom: 'Custom range',
};
export type PeriodPreset = keyof typeof LABELS;

/** The choices of a list that looks back. */
export const PAST_PERIODS: PeriodPreset[] = [
  'all',
  'today',
  'week',
  'month',
  'last-month',
  'semester',
  'last-semester',
  'custom',
];
/** The choices of a list of things to come. */
export const COMING_PERIODS: PeriodPreset[] = ['all', 'week', 'month', 'next-month', 'semester', 'custom'];

export const periodOptions = (presets: PeriodPreset[]) => presets.map((id) => ({ id, label: LABELS[id] }));

/** A link may name only the days: that is a custom range. */
export const parsePreset = (value: string | null | undefined, from?: string, to?: string): PeriodPreset =>
  value && value in LABELS ? (value as PeriodPreset) : from || to ? 'custom' : 'all';

export type Period = {
  preset: PeriodPreset;
  /** First day, inclusive (YYYY-MM-DD); null for all time. */
  from: string | null;
  /** Last day, inclusive; null for all time. */
  to: string | null;
  /** "All time", "This month", "Custom range". */
  label: string;
  /** What the period covers: "up to now", "3 Nov 2026", "1 – 3 Nov 2026". */
  note: string;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Start of a day in the makerspace time zone, as an ISO instant. */
export const dayStart = (day: string) => zonedDateTimeToISO(day, '00:00');

const at = (day: string) => new Date(`${day}T12:00:00Z`);
const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(APP_LOCALE, { ...options, timeZone: 'UTC' });
const fullDay = format({ day: 'numeric', month: 'short', year: 'numeric' });
const dayMonth = format({ day: 'numeric', month: 'short' });
const dayOnly = format({ day: 'numeric' });
const dayText = (day: string) => fullDay.format(at(day));

/** "3 Nov 2026", "1 – 3 Nov 2026", "28 Oct – 3 Nov 2026" or "28 Dec 2025 – 3 Jan 2026". */
export function dayRangeText(from: string, to: string): string {
  if (from === to) return fullDay.format(at(from));
  const start =
    from.slice(0, 7) === to.slice(0, 7)
      ? dayOnly.format(at(from))
      : from.slice(0, 4) === to.slice(0, 4)
        ? dayMonth.format(at(from))
        : fullDay.format(at(from));
  return `${start} – ${fullDay.format(at(to))}`;
}

/** The first day of the month `count` months after the one `day` is in. */
function monthStart(day: string, count = 0): string {
  const date = at(`${day.slice(0, 8)}01`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 10);
}

/** The first day of the semester: winter from 1 October to the end of February, summer from 1 March to 30 September. */
function semesterStart(day: string): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  if (month >= 10) return `${year}-10-01`;
  return month >= 3 ? `${year}-03-01` : `${year - 1}-10-01`;
}

/** First and last day of the semester `offset` semesters away from the one `day` is in. */
export function semesterRange(day: string, offset: number): { from: string; to: string } {
  let from = semesterStart(day);
  for (let step = 0; step > offset; step -= 1) from = semesterStart(addCalendarDays(from, -1));
  return { from, to: addCalendarDays(monthStart(from, from.slice(5, 7) === '10' ? 5 : 7), -1) };
}

/** First and last day of a preset that is not finished by `today`. */
function presetDays(preset: PeriodPreset, today: string): [string, string] | null {
  const until = (next: string) => addCalendarDays(next, -1);
  const semester = semesterStart(today);
  const semesterMonths = semester.slice(5, 7) === '10' ? 5 : 7;
  switch (preset) {
    case 'today':
      return [today, today];
    case 'week': {
      const monday = addCalendarDays(today, -((at(today).getUTCDay() + 6) % 7));
      return [monday, addCalendarDays(monday, 6)];
    }
    case 'month':
      return [monthStart(today), until(monthStart(today, 1))];
    case 'last-month':
      return [monthStart(today, -1), until(monthStart(today))];
    case 'next-month':
      return [monthStart(today, 1), until(monthStart(today, 2))];
    case 'semester':
      return [semester, until(monthStart(semester, semesterMonths))];
    case 'last-semester':
      return [semesterStart(until(semester)), until(semester)];
    default:
      return null;
  }
}

/**
 * The days a preset covers on the day `now` falls on. The week starts on Monday. A current period ends today, or with
 * `coming` on its last day. A custom range needs at least one valid day and From not after Through; anything else
 * falls back to all time.
 */
export function resolvePeriod(preset: PeriodPreset, from = '', to = '', now = new Date(), coming = false): Period {
  const today = dateInAppTimeZone(now);
  const days = presetDays(preset, today);
  if (days) {
    const last = !coming && days[1] > today ? today : days[1];
    return { preset, from: days[0], to: last, label: LABELS[preset], note: dayRangeText(days[0], last) };
  }
  if (preset === 'custom') {
    const first = DAY.test(from) ? from : null;
    const last = DAY.test(to) ? to : null;
    if (first && last && first <= last)
      return { preset, from: first, to: last, label: LABELS.custom, note: dayRangeText(first, last) };
    if (first && !last) return { preset, from: first, to: null, label: LABELS.custom, note: `From ${dayText(first)}` };
    if (last && !first) return { preset, from: null, to: last, label: LABELS.custom, note: `Until ${dayText(last)}` };
  }
  return { preset: 'all', from: null, to: null, label: LABELS.all, note: 'up to now' };
}

/** Whether a day (or the day of an instant) lies in the period. */
export function inPeriod(period: Pick<Period, 'from' | 'to'>, instant: string): boolean {
  if (!period.from && !period.to) return true;
  const day = DAY.test(instant) ? instant : dateInAppTimeZone(instant);
  return (!period.from || day >= period.from) && (!period.to || day <= period.to);
}

/** The period as [from, to) instants for endpoints that take times; unbounded sides are omitted. */
export function periodInstants(period: Pick<Period, 'from' | 'to'>): { from?: string; to?: string } {
  return {
    ...(period.from ? { from: dayStart(period.from) } : {}),
    ...(period.to ? { to: dayStart(addCalendarDays(period.to, 1)) } : {}),
  };
}

/** "Cash register · This month" names a custom range by its days. */
export const periodName = (period: Period) => (period.preset === 'custom' ? period.note : period.label);

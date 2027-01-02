// Days as "YYYY-MM-DD", both ends of a range included.
export type DateRange = { from: string; to: string };

const DAY_MS = 86_400_000;
const parseDay = (value: string) => Date.parse(`${value}T12:00:00Z`);
const formatDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (value: string, days: number) => formatDay(parseDay(value) + days * DAY_MS);
export const daysBetween = (from: string, to: string) => Math.round((parseDay(to) - parseDay(from)) / DAY_MS) + 1;

export function addMonths(value: string, months: number) {
  const date = new Date(parseDay(value));
  date.setUTCMonth(date.getUTCMonth() + months);
  return formatDay(date.getTime());
}

const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
/** "Sept ’26" for "2026-09": the year keeps the labels of a twelve-month period apart. */
export const monthLabel = (month: string) =>
  `${monthFormat.format(new Date(`${month}-01T12:00:00Z`))} ’${month.slice(2, 4)}`;

const dayMonthFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "7 Sep" for a week or day start. */
export const dayMonthLabel = (day: string) => dayMonthFormat.format(new Date(parseDay(day)));

/** Monday of the week that contains the day. */
export const weekStart = (day: string) => addDays(day, -((new Date(parseDay(day)).getUTCDay() + 6) % 7));

/** Monday to Sunday of the week that contains the day. */
export const weekOf = (day: string) => {
  const monday = weekStart(day);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
};

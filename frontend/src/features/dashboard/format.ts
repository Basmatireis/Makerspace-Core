import type { ComingUpItem, PublicOpenDay } from '../../api/generated/models';
import { APP_LOCALE, APP_TIME_ZONE, dateInAppTimeZone, formatTime } from '../../app/dateTime';

const DAY_MS = 86_400_000;

const weekdayFormat = new Intl.DateTimeFormat(APP_LOCALE, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: APP_TIME_ZONE,
});
const longDayFormat = new Intl.DateTimeFormat(APP_LOCALE, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: APP_TIME_ZONE,
});
const hourFormat = new Intl.DateTimeFormat(APP_LOCALE, { hour: 'numeric', hourCycle: 'h23', timeZone: APP_TIME_ZONE });
const monthYearFormat = new Intl.DateTimeFormat(APP_LOCALE, {
  month: 'long',
  year: 'numeric',
  timeZone: APP_TIME_ZONE,
});
const shortDateFormat = new Intl.DateTimeFormat(APP_LOCALE, { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "Today", "Tomorrow" or "Sat 24 Oct", in the makerspace time zone. */
export function dayLabel(startsAt: string, now: number): string {
  const day = dateInAppTimeZone(startsAt);
  if (day === dateInAppTimeZone(new Date(now))) return 'Today';
  if (day === dateInAppTimeZone(new Date(now + DAY_MS))) return 'Tomorrow';
  return weekdayFormat.format(new Date(startsAt));
}

/** "Today · 14:00–18:00". */
export function when(startsAt: string, endsAt: string, now: number): string {
  return `${dayLabel(startsAt, now)} · ${formatTime(startsAt)}–${formatTime(endsAt)}`;
}

export function countdown(startsAt: string, endsAt: string, now: number): string {
  const start = new Date(startsAt).getTime();
  if (start <= now) return `Happening now · until ${formatTime(endsAt)}`;
  const hours = (start - now) / 3_600_000;
  if (hours < 1) return `Starts in ${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 24) return `Starts in ${Math.round(hours)} h`;
  const days = Math.round(hours / 24);
  return `In ${days} ${days === 1 ? 'day' : 'days'}`;
}

export function greeting(now: number): string {
  const hour = Number(hourFormat.format(new Date(now)));
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  return hour < 18 ? 'Good afternoon' : 'Good evening';
}

type GreetingInput = {
  now: number;
  firstName: string;
  funGreetings: readonly string[];
  /** How many of 100 visits show a playful greeting. */
  funGreetingShare: number;
  /** Uniform in [0, 1). Called once for the share check and once to choose the greeting. */
  random: () => number;
};

/**
 * The dashboard title. Playful greetings appear in `funGreetingShare` of 100 visits; `{name}` becomes the first name,
 * and a greeting without it stands alone. Otherwise the time-of-day greeting followed by the first name.
 */
export function pickGreeting({ now, firstName, funGreetings, funGreetingShare, random }: GreetingInput): string {
  if (funGreetings.length > 0 && random() * 100 < funGreetingShare) {
    const index = Math.min(funGreetings.length - 1, Math.floor(random() * funGreetings.length));
    return funGreetings[index].replaceAll('{name}', firstName);
  }
  return `${greeting(now)}, ${firstName}`;
}

/** A `random` that replays numbers drawn once, so a page keeps its greeting across renders. */
export function replayRandom(rolls: readonly number[]): () => number {
  let next = 0;
  return () => rolls[next++ % rolls.length];
}

export function longToday(now: number): string {
  return longDayFormat.format(new Date(now));
}

/** "less than a month", "5 months" or "1.5 years". */
export function memberFor(since: string, now: number): string {
  const months = Math.floor((now - new Date(since).getTime()) / (30.4 * DAY_MS));
  if (months < 1) return 'less than a month';
  if (months < 12) return `${months} ${months === 1 ? 'month' : 'months'}`;
  return `${new Intl.NumberFormat(APP_LOCALE, { maximumFractionDigits: 1 }).format(months / 12)} years`;
}

export function monthYear(value: string): string {
  return monthYearFormat.format(new Date(value));
}

/** A date-only value such as a semester end, "31 Jan". */
export function shortDate(value: string): string {
  return shortDateFormat.format(new Date(`${value}T12:00:00Z`));
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function upcomingOpenDays(days: PublicOpenDay[], now: number): PublicOpenDay[] {
  return days.filter((day) => day.status !== 'cancelled' && new Date(day.endsAt).getTime() > now);
}

/** What the person may leave: open days need open_days.signup, event shifts and registrations events.signup. */
export type LeaveRights = { openDays: boolean; events: boolean };

/** Whether the person may leave this coming-up item from the dashboard; the server names no version for a shift that can no longer be left. */
export const leavable = (item: ComingUpItem, rights: LeaveRights) =>
  item.kind === 'open_day'
    ? rights.openDays && item.openDayId !== undefined && item.timeslotId !== undefined
    : rights.events &&
      item.eventId !== undefined &&
      (item.kind === 'event_registration' ? item.canCancel === true : item.assignmentVersion !== undefined);

/** What leaving is called, by kind of commitment. */
export const leaveTexts = {
  open_day: {
    heading: 'Leave this open day?',
    action: 'Leave open day',
    busy: 'Leaving…',
    hint: 'The Leitung sees the open place on the staffing page.',
    error: 'Could not leave the open day',
  },
  event_shift: {
    heading: 'Leave this shift?',
    action: 'Leave shift',
    busy: 'Leaving…',
    hint: 'Your place is open for others again.',
    error: 'Could not leave the shift',
  },
  event_registration: {
    heading: 'Cancel your registration?',
    action: 'Cancel registration',
    busy: 'Cancelling…',
    hint: 'This cancels your registration for the event.',
    error: 'Could not cancel the registration',
  },
} as const;

/** "With Noah", "With Noah and Lena", "With Noah, Lena and 3 others"; `unnamed` helpers only count. */
export function withPeople(names: readonly string[], unnamed = 0): string {
  const all = names.length + unnamed;
  if (all === 0) return 'Only you so far';
  const shown = names.slice(0, all > 3 ? 2 : 3);
  const others = all - shown.length;
  const parts = others > 0 ? [...shown, plural(others, 'other')] : shown;
  return `With ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}`;
}

/** "Setup, Helper", or only the shift when its position has the same name. */
export const shiftLabel = (shift: string, position?: string) =>
  position && position !== shift ? `${shift}, ${position}` : shift;

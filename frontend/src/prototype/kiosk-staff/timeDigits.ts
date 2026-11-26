/** Reads up to four typed digits as HHMM from the right: "930" is 9 h 30 min, "5" is 0 h 05 min. */
export function digitsToClock(digits: string) {
  const padded = digits.padStart(4, '0').slice(-4);
  return { hours: Number(padded.slice(0, 2)), minutes: Number(padded.slice(2)) };
}

export function clockToDigits(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}`;
}

/** The typed start as a moment: today at that time, or yesterday when that time has not come yet today. */
export function startFromDigits(digits: string, now = new Date()) {
  const { hours, minutes } = digitsToClock(digits);
  const start = new Date(now);
  start.setHours(hours, minutes, 0, 0);
  if (start.getTime() > now.getTime()) start.setDate(start.getDate() - 1);
  return start;
}

/**
 * Keeps an already-done run in the past: when start plus duration would end after now, the start moves back to
 * now minus the duration (rounded down to five minutes).
 */
export function fitStartDigits(startDigits: string, durationMinutes: number, now = new Date()) {
  const start = startFromDigits(startDigits, now);
  if (start.getTime() + durationMinutes * 60_000 <= now.getTime()) return startDigits;
  const moved = new Date(now.getTime() - durationMinutes * 60_000);
  moved.setMinutes(Math.floor(moved.getMinutes() / 5) * 5, 0, 0);
  return clockToDigits(moved);
}

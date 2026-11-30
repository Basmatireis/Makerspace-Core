/** Reads up to four typed digits as HHMM from the right: "930" is 9 h 30 min, "5" is 0 h 05 min. */
export function digitsToClock(digits: string) {
  const padded = digits.padStart(4, '0').slice(-4);
  return { hours: Number(padded.slice(0, 2)), minutes: Number(padded.slice(2)) };
}

export function clockToDigits(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Minutes as duration digits: 95 is "135" (1 h 35 min). */
export function minutesToDigits(minutes: number) {
  return `${Math.floor(minutes / 60)}${String(minutes % 60).padStart(2, '0')}`;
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

/** An hour ago, rounded down to five minutes: the start an already-done run is offered. */
export function roundedHourAgo(now = new Date()) {
  const date = new Date(now.getTime() - 3_600_000);
  date.setMinutes(Math.floor(date.getMinutes() / 5) * 5, 0, 0);
  return date;
}

/** Adds a key to a typed amount: at most six digits before and three after the decimal comma, no leading zeros. */
export function typeAmount(current: string, key: string) {
  const next = key === ',' ? (current.includes(',') ? current : `${current || '0'},`) : current + key;
  const [whole = '', fraction] = next.split(',');
  if (whole.length > 6 || (fraction !== undefined && fraction.length > 3)) return current;
  return next.replace(/^0+(?=\d)/, '');
}

/** A typed amount ("12,5") as the API's decimal ("12.5"), or null when it is not above zero. */
export function amountToDecimal(digits: string) {
  const normalized = digits.replace(',', '.').replace(/\.$/, '');
  if (!/^\d+(\.\d+)?$/.test(normalized) || Number(normalized) <= 0) return null;
  return normalized.replace(/^0+(?=\d)/, '');
}

/** An API decimal ("12.500") as typed digits ("12,5"). */
export function decimalToAmount(value: string) {
  const [whole = '0', fraction = ''] = value.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${whole},${trimmed}` : whole;
}

/** Reads up to four typed digits as HHMM from the right: "930" is 9 h 30 min, "5" is 0 h 05 min. */
export function digitsToClock(digits: string) {
  const padded = digits.padStart(4, '0').slice(-4);
  return { hours: Number(padded.slice(0, 2)), minutes: Number(padded.slice(2)) };
}

export function clockToDigits(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}`;
}

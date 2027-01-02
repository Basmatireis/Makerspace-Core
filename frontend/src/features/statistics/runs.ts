// When machines ran, and how that lies over the open days.
import { daysOf, hoursOn, weekdayOf, type Dataset, type OpenDay, type Run } from './data';
import { type Slice } from './compute';
import { addDays, daysBetween } from './period';

/** Runs that touch the days, also those started before; `among` narrows them to those. */
export function runsIn(data: Dataset, from: string, to: string, among?: Set<Run>): Run[] {
  const found = new Set<Run>();
  for (let day = from; day <= to; day = addDays(day, 1))
    for (const run of data.runsOn(day)) if (!among || among.has(run)) found.add(run);
  return [...found].sort((a, b) => a.from - b.from);
}
export function machinesDuring(data: Dataset, open: OpenDay) {
  const hours = new Map<string, number>();
  for (const run of data.runsOn(open.day)) hours.set(run.machine, (hours.get(run.machine) ?? 0) + hoursOn(run, open));
  return data.machines
    .map((machine) => ({ ...machine, hours: hours.get(machine.id) ?? 0 }))
    .filter((item) => item.hours > 0)
    .sort((a, b) => b.hours - a.hours);
}
/** Where the running time lies: while open, before or after an open day, on other days. */
export function overOpenDays(data: Dataset, runs: Run[]) {
  const result = { open: 0, around: 0, closed: 0, days: new Set<string>(), weekdays: new Map<number, number>() };
  for (const run of runs) {
    let open = 0;
    for (const day of daysOf(run)) {
      const opening = data.openOn(day);
      const hours = opening ? hoursOn(run, opening) : 0;
      if (!opening || !hours) continue;
      open += hours;
      result.days.add(day);
      result.weekdays.set(opening.weekday, (result.weekdays.get(opening.weekday) ?? 0) + hours);
    }
    result.open += open;
    if (data.openOn(run.day)) result.around += run.hours - open;
    else result.closed += run.hours - open;
  }
  return result;
}
/** Cuts a run at every full hour. */
function eachHour(run: Run, visit: (hour: number, length: number) => void) {
  let time = run.from;
  while (time < run.to - 1e-6) {
    const hour = Math.floor(time + 1e-6);
    const next = Math.min(run.to, hour + 1);
    visit(hour, next - time);
    time = next;
  }
}
const dayOf = (hours: number) => new Date(hours * 3_600_000).toISOString().slice(0, 10);
/** Running hours for every weekday and hour of the day, summed. */
export function byHour(runs: Run[]) {
  const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const run of runs)
    eachHour(run, (hour, length) => {
      cells[weekdayOf(dayOf(hour))][hour % 24] += length;
    });
  return cells;
}
/** The weekdays and hours that were open at least once. */
export function openHoursOf({ days }: Slice) {
  const open = new Set<string>();
  for (const day of days)
    for (let hour = Math.floor(day.from); hour < day.to; hour += 1)
      open.add(`${(day.weekday + Math.floor(hour / 24)) % 7}-${hour % 24}`);
  return open;
}

/** An open day from 8:00 to 8:00 the next morning: on how many of the open days it ran in each hour, while open and before or after. */
export const PROFILE_FROM = 8;
export function dayProfile(data: Dataset, runs: Run[], days: OpenDay[]) {
  const hours = Array.from({ length: 24 }, () => ({ open: 0, around: 0 }));
  const known = new Set(days.map((item) => item.day));
  for (const run of runs)
    eachHour(run, (hour, length) => {
      const day = dayOf(hour - PROFILE_FROM);
      const open = known.has(day) ? data.openOn(day) : undefined;
      if (!open) return;
      const index = ((hour % 24) - PROFILE_FROM + 24) % 24;
      const clock = index + PROFILE_FROM;
      hours[index][clock >= open.from && clock < open.to ? 'open' : 'around'] += length;
    });
  return hours.map((item) => ({
    open: item.open / Math.max(1, days.length),
    around: item.around / Math.max(1, days.length),
  }));
}
/** Days of the period the machine could not be used. */
export function daysOut(data: Dataset, machine: string, range: { from: string; to: string }) {
  const out = new Set<string>();
  for (const { from, to } of data.outagesOf(machine)) {
    const first = from > range.from ? from : range.from;
    const last = to < range.to ? to : range.to;
    if (first <= last) for (let step = 0; step < daysBetween(first, last); step += 1) out.add(addDays(first, step));
  }
  return out.size;
}
export const weeksOf = (range: { from: string; to: string }) => Math.max(1, daysBetween(range.from, range.to) / 7);

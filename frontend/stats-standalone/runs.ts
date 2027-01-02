// PROTOTYPE: when machines ran, and how that lies over the open days. Core has start and end of every run.
import { addDays, weekStart } from '../src/features/machinelogbook/statistics/period';
import { JOBS, MACHINES, OPEN_DAYS, weekdayOf, type Job, type OpenDay } from './data';
import { sum, type Slice } from './compute';

export const at = (day: string, hour: number) => Date.parse(`${day}T00:00:00Z`) / 3_600_000 + hour;
export const startOf = (job: Job) => at(job.day, job.start);
export const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));
const byDay = new Map(OPEN_DAYS.map((open) => [open.day, open]));
export const openOn = (day: string) => byDay.get(day);
/** Hours of a run on each open day it touches; prints can run for days. */
function onOpenDays(job: Job) {
  const from = startOf(job); const found: { open: OpenDay; hours: number }[] = [];
  for (let day = job.day; at(day, 0) < from + job.hours; day = addDays(day, 1)) { const open = byDay.get(day); const hours = open ? overlap(from, from + job.hours, at(day, open.from), at(day, open.to)) : 0; if (open && hours) found.push({ open, hours }); }
  return found;
}
/** Running hours on one day, while the lab was open and outside. */
export function hoursOn(jobs: Job[], day: string) {
  const open = byDay.get(day); let inside = 0; let all = 0;
  for (const job of jobs) { const from = startOf(job); const to = from + job.hours; all += overlap(from, to, at(day, 0), at(day, 24)); if (open) inside += overlap(from, to, at(day, open.from), at(day, open.to)); }
  return { open: inside, outside: Math.max(0, all - inside) };
}
export const weekOf = (day: string) => { const monday = weekStart(day); return Array.from({ length: 7 }, (_, index) => addDays(monday, index)); };
/** Every run that touches the days, also those started before. */
export const runsIn = (from: string, to: string, jobs = JOBS) => jobs.filter((job) => job.day <= to && job.day >= addDays(from, -3) && startOf(job) + job.hours > at(from, 0));
export function machinesDuring(open: OpenDay) {
  const runs = runsIn(open.day, open.day);
  return MACHINES.map((machine) => ({ ...machine, hours: sum(runs.filter((job) => job.machine === machine.id).map((job) => overlap(startOf(job), startOf(job) + job.hours, at(open.day, open.from), at(open.day, open.to)))) })).filter((item) => item.hours > 0).sort((a, b) => b.hours - a.hours);
}
/** Where the running time of some jobs lies: while open, before or after an open day, on other days. */
export function overOpenDays(jobs: Job[]) {
  const result = { open: 0, around: 0, closed: 0, days: new Set<string>(), weekdays: new Map<number, number>() };
  for (const job of jobs) {
    const parts = onOpenDays(job); const open = sum(parts.map((part) => part.hours)); result.open += open;
    if (byDay.has(job.day)) result.around += job.hours - open; else result.closed += job.hours - open;
    for (const part of parts) { result.days.add(part.open.day); result.weekdays.set(part.open.weekday, (result.weekdays.get(part.open.weekday) ?? 0) + part.hours); }
  }
  return result;
}
/** Running hours for every weekday and hour of the day, summed. */
export function byHour(jobs: Job[]) {
  const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const job of jobs) {
    let time = startOf(job); const end = time + job.hours;
    while (time < end - 1e-6) { const next = Math.min(end, Math.floor(time + 1e-6) + 1); const hour = Math.floor(time + 1e-6) % 24; const day = new Date(Math.floor(time + 1e-6) * 3_600_000).toISOString().slice(0, 10); cells[weekdayOf(day)][hour] += next - time; time = next; }
  }
  return cells;
}
/** How often an open day covered each weekday and hour. */
export const openHoursOf = ({ days }: Slice) => { const open = new Set<string>(); for (const day of days) for (let hour = day.from; hour < day.to; hour += 1) open.add(`${day.weekday}-${hour}`); return open; };

import { addDays, dayMonthLabel, weekStart } from '../src/features/machinelogbook/statistics/period';
import { BREAKS, MACHINES, OUTAGES, type Job } from './data';
import { hoursText, WEEKDAYS } from './compute';
import { useSay } from './report/mode';
import { at, openOn, runsIn, startOf } from './runs';

/** Which machine ran when: a week or one day, with the open days behind the runs. */
export function Timeline({ days, jobs, machines, selected, onRun, onDay }: { days: string[]; jobs: Job[]; machines: typeof MACHINES; selected?: number; onRun: (job: Job) => void; onDay: (day: string) => void }) {
  const say = useSay(); const one = days.length === 1; const first = at(days[0], 0); const length = days.length * 24; const left = (time: number) => `${((time - first) / length) * 100}%`;
  const runs = runsIn(days[0], days[days.length - 1], jobs);
  const band = (from: number, to: number) => ({ insetInlineStart: left(Math.max(first, from)), inlineSize: `${((Math.min(first + length, to) - Math.max(first, from)) / length) * 100}%` });
  return (
    <div className="st-time">
      <div className="st-time__head"><span /><div>{one ? [0, 4, 8, 12, 16, 20].map((hour) => <span key={hour} style={{ insetInlineStart: `${(hour / 24) * 100}%` }}>{hour}:00</span>)
        : days.map((day, index) => { const open = openOn(day); return <button type="button" key={day} style={{ insetInlineStart: `${(index / 7) * 100}%` }} onClick={() => onDay(day)} title="Show this day alone"><strong>{say(WEEKDAYS[index].slice(0, 3))} {Number(day.slice(8))}</strong><small>{open ? `${open.from} – ${open.to} h` : BREAKS.some(([from, to]) => day >= from && day <= to) ? say('Break') : say('Closed')}</small></button>; })}</div></div>
      <div className="st-time__rows"><div className="st-time__ground" aria-hidden="true"><div>
        {(one ? [0, 4, 8, 12, 16, 20].map((hour) => first + hour) : days.map((day) => at(day, 0))).map((time) => <i key={time} style={{ insetInlineStart: left(time) }} />)}
        {days.map((day) => { const open = openOn(day); return open && <b key={day} style={band(at(day, open.from), at(day, open.to))} />; })}</div></div>
      {machines.map((machine) => <div key={machine.id} className="st-time__row"><span>{machine.name}</span><div>
        {(OUTAGES[machine.id] ?? []).filter(([from, to]) => to >= days[0] && from <= days[days.length - 1]).map(([from, to, why]) => <em key={from} title={why} style={band(at(from, 0), at(to, 24))}>{why}</em>)}
        {runs.filter((job) => job.machine === machine.id).map((job) => { const from = startOf(job); return <button type="button" key={job.no} aria-pressed={job.no === selected} className={job.outcome === 'Failed' ? 'is-failed' : undefined} style={band(from, from + job.hours)} onClick={() => onRun(job)} aria-label={`${machine.name}, ${dayMonthLabel(job.day)}, ${hoursText(job.hours)}, ${job.outcome}`} />; })}
      </div></div>)}</div>
    </div>
  );
}
export const weekOf = (day: string) => { const monday = weekStart(day); return Array.from({ length: 7 }, (_, index) => addDays(monday, index)); };

import { dayMonthLabel } from '../src/features/machinelogbook/statistics/period';
import { BREAKS, OUTAGES, type Job, type MACHINES } from './data';
import { hoursText, sum, WEEKDAYS } from './compute';
import { at, hoursOn, openOn, overlap, runsIn, startOf } from './runs';

type Machine = (typeof MACHINES)[number];
const outOn = (machine: string, day: string) => (OUTAGES[machine] ?? []).find(([from, to]) => day >= from && day <= to)?.[2];
const inBreak = (day: string) => BREAKS.some(([from, to]) => day >= from && day <= to);
const Split = ({ open, outside, top }: { open: number; outside: number; top: number }) => <i><b style={{ inlineSize: `${(open / top) * 100}%` }} /><b className="is-outside" style={{ inlineSize: `${(outside / top) * 100}%` }} /></i>;

/** A week as a table: how long each machine ran on each day, and how much of it while the lab was open. */
export function Week({ days, jobs, machines, selected, onCell, onDay }: { days: string[]; jobs: Job[]; machines: Machine[]; selected?: string; onCell: (id: string) => void; onDay: (day: string) => void }) {
  const runs = runsIn(days[0], days[6], jobs);
  const cells = machines.map((machine) => days.map((day) => hoursOn(runs.filter((job) => job.machine === machine.id), day)));
  const top = Math.max(1, ...cells.flat().map((cell) => cell.open + cell.outside));
  return (
    <table className="st-week"><thead><tr><th scope="col">Hours run</th>{days.map((day, index) => { const open = openOn(day); return <th scope="col" key={day} className={open ? 'is-open' : undefined}><button type="button" onClick={() => onDay(day)} aria-label={`Look at ${WEEKDAYS[index]}, ${dayMonthLabel(day)} alone`}><strong>{WEEKDAYS[index].slice(0, 3)} {Number(day.slice(8))}</strong><small>{open ? `Open ${open.from}–${open.to}` : inBreak(day) ? 'Break' : 'Closed'}</small></button></th>; })}</tr></thead>
      <tbody>{machines.map((machine, row) => <tr key={machine.id}><th scope="row">{machine.name}</th>{days.map((day, column) => {
        const cell = cells[row][column]; const all = cell.open + cell.outside; const out = outOn(machine.id, day); const id = `${machine.id}|${day}`;
        return <td key={day} className={openOn(day) ? 'is-open' : undefined}>{all ? <button type="button" aria-pressed={id === selected} onClick={() => onCell(id)} aria-label={`${machine.name}, ${WEEKDAYS[column]}: ${hoursText(all)}, ${hoursText(cell.open)} of it while open`}><strong>{hoursText(all)}</strong><Split {...cell} top={top} /></button> : <span title={out}>{out ? 'Out of order' : '–'}</span>}</td>; })}</tr>)}</tbody>
      <tfoot><tr><th scope="row">All machines</th>{days.map((day, column) => <td key={day} className={openOn(day) ? 'is-open' : undefined}>{hoursText(sum(cells.map((row) => row[column].open + row[column].outside)))}</td>)}</tr></tfoot></table>
  );
}

/** One day by the clock. The opening hours are marked and named, and runs change their colour where the lab closes. */
export function Day({ day, jobs, machines, selected, onRun }: { day: string; jobs: Job[]; machines: Machine[]; selected?: number; onRun: (job: Job) => void }) {
  const open = openOn(day); const runs = runsIn(day, day, jobs); const zero = at(day, 0);
  const from = Math.max(0, Math.floor(Math.min(open?.from ?? 24, ...runs.map((job) => startOf(job) - zero), 16)) - 1); const length = 24 - from; const step = length > 14 ? 3 : length > 9 ? 2 : 1;
  const ticks = Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => hour >= from && (hour - from) % step === 0);
  const place = (start: number, end: number) => ({ insetInlineStart: `${((Math.max(from, start) - from) / length) * 100}%`, inlineSize: `${((Math.min(24, end) - Math.max(from, start)) / length) * 100}%` });
  return (
    <div className="st-time">
      <div className="st-time__head"><span /><div>{open && <strong style={place(open.from, open.to)}>Open {open.from}–{open.to}</strong>}{ticks.map((hour) => <span key={hour} style={{ insetInlineStart: `${((hour - from) / length) * 100}%` }}>{hour}:00</span>)}</div></div>
      <div className="st-time__rows"><div className="st-time__ground" aria-hidden="true"><div>{ticks.map((hour) => <i key={hour} style={{ insetInlineStart: `${((hour - from) / length) * 100}%` }} />)}{open && <b style={place(open.from, open.to)} />}</div></div>
        {machines.map((machine) => { const out = outOn(machine.id, day); return <div key={machine.id} className="st-time__row"><span>{machine.name}</span><div>{out && <em>Out of order: {out}</em>}
          {runs.filter((job) => job.machine === machine.id).map((job) => {
            const start = Math.max(0, startOf(job) - zero); const end = Math.min(24, startOf(job) - zero + job.hours); const inside = open ? overlap(start, end, open.from, open.to) : 0; const before = open ? Math.max(0, Math.min(end, open.from) - start) : 0;
            const part = (value: number) => `${(value / (end - start)) * 100}%`; const wide = (end - start) / length > 0.08;
            return <button type="button" key={job.no} aria-pressed={job.no === selected} className={job.outcome === 'Failed' ? 'is-failed' : undefined} onClick={() => onRun(job)} aria-label={`${machine.name}, ${hoursText(job.hours)}, ${job.outcome}`}
              style={{ ...place(start, end), '--before': part(before), '--closes': part(before + inside) } as React.CSSProperties}>{wide && hoursText(job.hours)}</button>; })}
        </div></div>; })}</div>
    </div>
  );
}

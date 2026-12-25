import { useState } from 'react';
import { StackCard } from '../src/app/components/CardList';
import { dayMonthLabel, daysBetween } from '../src/features/machinelogbook/statistics/period';
import { TRAININGS, type OpenDay } from './data';
import { count, decimal, measure, occupancy, sum, WEEKDAYS } from './compute';
import { Bars, Figure, Heat } from './charts';
import { Change, DataList, Panel, Part } from './parts';
import { useStats } from './store';

const average = (days: OpenDay[], of: (day: OpenDay) => number) => (days.length ? sum(days.map(of)) / days.length : 0);
export function Visits({ pick }: { pick?: string }) {
  const { now, then, range } = useStats();
  const cells = occupancy(now.days); const cellsThen = then && occupancy(then.days);
  const [chosen, setChosen] = useState(pick);
  const fullest = [...cells].sort((a, b) => b.average - a.average)[0];
  const cell = cells.find((item) => `${item.weekday}-${item.hour}` === chosen) ?? fullest;
  const [asStaff, setAsStaff] = useState(false);
  const hours = [...new Set(cells.map((item) => item.hour))].sort((a, b) => a - b);
  const weekdays = [...new Set(cells.map((item) => item.weekday))].sort();
  const slots = weekdays.map((weekday) => {
    const days = now.days.filter((day) => day.weekday === weekday); const old = then?.days.filter((day) => day.weekday === weekday);
    return { id: String(weekday), name: WEEKDAYS[weekday], time: `${days[0].from}:00 – ${days[0].to}:00`, days, visits: average(days, (day) => day.visitors), before: old ? average(old, (day) => day.visitors) : null, hour: average(days, (day) => day.visitors / (day.to - day.from)), staff: average(days, (day) => day.staff) };
  });
  const months = daysBetween(range.from, range.to) / 30.4;
  const trainings = TRAININGS.map((item) => {
    const people = new Set(now.jobs.filter((job) => job.process === item.process).map((job) => job.person)).size;
    const added = Math.round(item.perMonth * months); const total = item.before + added;
    return { id: item.name, ...item, added, total, used: Math.min(total, people) };
  });
  if (!cell) return <StackCard title="Visits"><p className="st-quiet">The lab was not open in this period.</p></StackCard>;
  const key = `${cell.weekday}-${cell.hour}`; const old = cellsThen?.find((item) => `${item.weekday}-${item.hour}` === key);
  return (
    <div className="st-stack">
      <div className="st-split">
        <div className="st-stack">
        <Figure title={asStaff ? 'Visitors for each person on shift' : 'People in the lab'} action={<button type="button" className="st-link" onClick={() => setAsStaff(!asStaff)}>{asStaff ? 'Show people' : 'Show per person on shift'}</button>}
          table={{ head: ['', ...hours.map((hour) => `${hour}:00`)], rows: weekdays.map((weekday) => [WEEKDAYS[weekday], ...hours.map((hour) => { const item = cells.find((entry) => entry.weekday === weekday && entry.hour === hour); return item ? decimal(asStaff ? item.perStaff : item.average) : 'closed'; })]) }}>
          <Heat wide label="Average people by weekday and hour" rows={weekdays.map((weekday) => WEEKDAYS[weekday])} columns={hours.map((hour) => `${hour}:00`)} selected={key} onSelect={setChosen}
            cells={cells.map((item) => ({ key: `${item.weekday}-${item.hour}`, row: weekdays.indexOf(item.weekday), column: hours.indexOf(item.hour), value: asStaff ? item.perStaff : item.average, text: count(asStaff ? item.perStaff : item.average), title: `${WEEKDAYS[item.weekday]} ${item.hour}:00, ${decimal(item.average)} people on average` }))} />
          <p className="st-quiet">Average of all open days in the period. Select an hour to see its days.</p>
        </Figure>
        <DataList label="Open days by weekday" rows={slots} sort={2} columns={[
          { header: 'Weekday', cell: (row) => <span className="st-lines"><strong>{row.name}</strong><small>{row.time}</small></span>, value: (row) => Number(row.id) },
          { header: 'Held', cell: (row) => row.days.length, value: (row) => row.days.length, end: true },
          { header: 'Visits per day', cell: (row) => decimal(row.visits), value: (row) => row.visits, end: true },
          { header: 'Change', cell: (row) => <Change by={measure('visitors')} now={row.visits} then={row.before} suffix={false} />, value: (row) => row.visits - (row.before ?? 0) },
          { header: 'Visits per open hour', cell: (row) => decimal(row.hour), value: (row) => row.hour, end: true },
          { header: 'On shift', cell: (row) => decimal(row.staff), value: (row) => row.staff, end: true },
        ]} />
        </div>
        <Panel title={`${WEEKDAYS[cell.weekday]}, ${cell.hour}:00 to ${cell.hour + 1}:00`} meta={`${cell.people.length} open days`}>
          <div className="st-big"><span>People on average</span><strong>{decimal(cell.average)}</strong><Change by={measure('visitors')} now={cell.average} then={old ? old.average : null} /></div>
          <dl className="st-facts"><dt>Most at once</dt><dd>{cell.most}</dd><dt>On shift</dt><dd>{decimal(sum(cell.staff) / cell.staff.length)}</dd><dt>Visitors per person on shift</dt><dd>{decimal(cell.perStaff)}</dd></dl>
          <Part title="Each open day"><Bars rows={cell.people.map((people, index) => ({ key: cell.days[index], name: dayMonthLabel(cell.days[index]), value: people, text: String(people) })).reverse()} limit={7} /></Part>
        </Panel>
      </div>
      <section className="st-block"><h2>Trained and using it</h2>
        <DataList label="Trainings" rows={trainings} sort={2} columns={[
          { header: 'Training', cell: (row) => <strong>{row.name}</strong>, value: (row) => row.name },
          { header: 'New in this period', cell: (row) => count(row.added), value: (row) => row.added, end: true },
          { header: 'Trained in total', cell: (row) => count(row.total), value: (row) => row.total, end: true },
          { header: 'Used it in this period', cell: (row) => <span className="st-meter"><span>{count(row.used)}</span><i><b style={{ inlineSize: `${(row.used / row.total) * 100}%` }} /></i><span>{count((row.used / row.total) * 100)} %</span></span>, value: (row) => row.used / row.total, className: 'st-wide' },
        ]} /></section>
    </div>
  );
}

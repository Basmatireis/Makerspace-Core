import { useState } from 'react';
import { addDays, dayMonthLabel, daysBetween } from '../src/features/machinelogbook/statistics/period';
import { Button } from '@carbon/react';
import { EVENTS, TRAININGS, weekdayOf, type OpenDay } from './data';
import { machinesDuring } from './runs';
import { bucketsOf, count, decimal, hoursText, measure, occupancy, percent, stepOf, sum, WEEKDAYS, within } from './compute';
import { Bars, Columns, Heat, Legend } from './charts';
import { Board, Picture, type TabProps } from './Board';
import { Dots, evenScale, Keys, Levels, Rows } from './forms';
import { Change, compareName, Panel, Part } from './parts';
import { useStats } from './store';
import { JobsLink } from './JobsLink';

const mean = (days: OpenDay[], of: (day: OpenDay) => number) => (days.length ? sum(days.map(of)) / days.length : 0);
const perShift = (days: OpenDay[]) => { const staff = sum(days.map((day) => day.staff * day.people.length)); return staff ? sum(days.flatMap((day) => day.people)) / staff : 0; };
export function Visitors({ go, figure, pick }: TabProps) {
  const { now, then, range, shift, compare, periodName } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'visits'); const [picked, setPicked] = useState<string | undefined>(pick);
  const choose = (id: string) => { setChosen(id); setPicked(undefined); };
  const visits = measure('visitors'); const step = stepOf(range); const buckets = bucketsOf(range, step);
  if (!now.days.length) return <Board picture={<Picture title="Visits"><p className="st-quiet">The lab was not open in this period.</p></Picture>} panel={<Panel title="Visits">{null}</Panel>} />;
  const cells = occupancy(now.days); const cellsThen = then && occupancy(then.days);
  const fullest = [...cells].sort((a, b) => b.average - a.average)[0];
  const days = (list: OpenDay[], limit = 6) => <Bars limit={limit} rows={[...list].reverse().map((day) => ({ key: day.day, name: `${WEEKDAYS[day.weekday].slice(0, 3)}, ${dayMonthLabel(day.day)}`, value: day.visitors, text: count(day.visitors) }))} />;
  const slots = [...new Set(now.days.map((day) => day.weekday))].sort().map((weekday) => { const own = now.days.filter((day) => day.weekday === weekday); const old = then?.days.filter((day) => day.weekday === weekday); return { weekday, own, value: mean(own, (day) => day.visitors), before: old?.length ? mean(old, (day) => day.visitors) : null }; });
  const months = daysBetween(range.from, range.to) / 30.4;
  const trainings = TRAININGS.map((item) => { const people = new Set(now.jobs.filter((job) => job.process === item.process).map((job) => job.person)).size; const added = Math.round(item.perMonth * months); const total = item.before + added; const used = Math.min(total, people); const recent = Math.min(used, new Set(now.jobs.filter((job) => job.process === item.process && job.day > addDays(range.to, -28)).map((job) => job.person)).size); return { ...item, added, total, used, recent }; });
  const perDay = mean(now.days, (day) => day.visitors);
  const figures = [
    { id: 'visits', group: 'When', label: 'Visits', value: visits.format(visits.value(now)), change: <Change by={visits} now={visits.value(now)} then={then && visits.value(then)} suffix={false} /> },
    { id: 'each', group: 'When', label: 'Each open day', value: `${count(now.days.length)} days`, change: <span className="st-change">{count(Math.max(...now.days.map((day) => day.visitors)))} on the fullest</span> },
    { id: 'day', group: 'When', label: 'Average per open day', value: decimal(perDay), change: <Change by={visits} now={perDay} then={then && mean(then.days, (day) => day.visitors)} suffix={false} /> },
    { id: 'hours', group: 'When', label: 'Fullest hour', value: `${WEEKDAYS[fullest.weekday].slice(0, 3)} ${fullest.hour}:00`, change: <span className="st-change">{count(fullest.average)} people on average</span> },
    { id: 'shift', group: 'Team and trainings', label: 'Visitors per person on shift', value: decimal(perShift(now.days)), change: <Change by={measure('inside')} now={perShift(now.days)} then={then && perShift(then.days)} suffix={false} /> },
    { id: 'trained', group: 'Team and trainings', label: 'Trained people who used it', value: percent((sum(trainings.map((item) => item.used)) / sum(trainings.map((item) => item.total))) * 100), change: <span className="st-change">{count(sum(trainings.map((item) => item.added)))} newly trained</span> },
  ];
  let picture; let panel;
  if (chosen === 'visits') {
    const at = buckets.findIndex((item) => item.key === picked); const bucket = buckets[at]; const values = buckets.map((item) => visits.value(within(now, item))); const before = then && buckets.map((item) => visits.value(within(then, item, shift)));
    const part = bucket ? within(now, bucket) : now;
    picture = <Picture title={`Visits per ${step}`} go={go} question={{ measure: 'visitors', by: 'none', over: 'time' }} note={visits.hint} legend={before ? <Legend items={[periodName]} before={compareName(compare)} events={buckets.some((item) => item.events.length)} /> : undefined} data={{ head: ['Period', 'Visits', ...(before ? [compareName(compare)] : [])], rows: buckets.map((item, index) => [item.title, values[index], ...(before ? [before[index]] : [])]) }} format={count}>
      <Columns label={`Visits per ${step}`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Visits', values }]} format={count} compare={before ?? undefined} compareName={compareName(compare)} closed={buckets.map((item) => item.closed)} events={buckets.map((item) => item.events)} selected={at < 0 ? null : at} onSelect={(index) => setPicked(index === null ? undefined : buckets[index].key)} /></Picture>;
    panel = <Panel title={bucket ? bucket.title : periodName} meta={`${count(part.days.length)} open days`}><div className="st-big"><strong>{count(visits.value(part))}</strong><Change by={visits} now={visits.value(part)} then={then && visits.value(bucket ? within(then, bucket, shift) : then)} /></div><Part title="Open days">{days(part.days)}</Part></Panel>;
  } else if (chosen === 'each') {
    const fullestDay = [...now.days].sort((a, b) => b.visitors - a.visitors)[0]; const at = now.days.findIndex((day) => day.day === picked); const day = at < 0 ? fullestDay : now.days[at];
    const ran = machinesDuring(day); const started = now.jobs.filter((job) => job.day === day.day); const year = (value: string) => `${WEEKDAYS[weekdayOf(value)]}, ${dayMonthLabel(value)} ${value.slice(0, 4)}`;
    picture = <Picture title="Visits on each open day" note="One column is one open day." data={{ head: ['Day', 'Weekday', 'Open', 'Visits', 'Most at once', 'On shift'], rows: now.days.map((item) => [item.day, WEEKDAYS[item.weekday], `${item.from}:00 – ${item.to}:00`, item.visitors, Math.max(...item.people), item.staff]) }} format={count}>
      <Columns label="Visits on each open day" labels={now.days.map((item) => dayMonthLabel(item.day))} titles={now.days.map((item) => year(item.day))} series={[{ name: 'Visits', values: now.days.map((item) => item.visitors) }]} format={count} events={now.days.map((item) => EVENTS.filter(([when]) => when === item.day).map(([, name]) => name))} selected={at < 0 ? now.days.indexOf(fullestDay) : at} onSelect={(index) => setPicked(index === null ? undefined : now.days[index].day)} /></Picture>;
    panel = <Panel title={year(day.day)} meta={`Open ${day.from}:00 – ${day.to}:00`}><div className="st-big"><strong>{count(day.visitors)} visits</strong><span className="st-change">{Math.max(...day.people)} people at once, {day.staff} on shift</span></div>
      <Part title="People in each hour"><Columns label="People in each hour" labels={day.people.map((_, index) => `${day.from + index}:00`)} series={[{ name: 'People', values: day.people }]} format={count} height={140} /></Part>
      <Part title="Machines that ran while open">{ran.length ? <Bars limit={4} rows={ran.map((item) => ({ key: item.id, name: item.name, value: item.hours, text: hoursText(item.hours) }))} /> : <p className="st-quiet">None.</p>}</Part>
      <div className="st-row"><JobsLink tab="visitors" count={started.length} from={day.day} to={day.day} /><Button kind="ghost" size="md" onClick={() => go('machines', 'timeline', day.day)}>Timeline</Button></div></Panel>;
  } else if (chosen === 'day') {
    const slot = slots.find((item) => String(item.weekday) === picked) ?? [...slots].sort((a, b) => b.value - a.value)[0]; const perOpen = evenScale(slots.flatMap((item) => item.own.map((day) => day.visitors)));
    picture = <Picture title="Visits per open day, by weekday" legend={<Keys items={[['dot', 'One open day'], ['mean', 'Average']]} />} go={go} question={{ measure: 'visitors', by: 'weekday', over: 'total' }} data={{ head: ['Weekday', 'Visits per open day', 'Open days', 'On shift'], rows: slots.map((item) => [WEEKDAYS[item.weekday], item.value, item.own.length, mean(item.own, (day) => day.staff)]) }} format={decimal}>
      <Rows selected={String(slot.weekday)} onSelect={setPicked} axis={perOpen.axis} rows={slots.map((item) => ({ id: String(item.weekday), name: WEEKDAYS[item.weekday], sub: `${item.own[0].from}:00 – ${item.own[0].to}:00`, text: decimal(item.value), change: <Change by={visits} now={item.value} then={item.before} suffix={false} />, draw: <Dots big values={item.own.map((day) => day.visitors)} place={perOpen.place} average={item.value} /> }))} /></Picture>;
    panel = <Panel title={WEEKDAYS[slot.weekday]} meta={`${slot.own.length} open days`}><div className="st-big"><strong>{decimal(slot.value)}</strong><Change by={visits} now={slot.value} then={slot.before} /></div><dl className="st-facts"><dt>Visits per open hour</dt><dd>{decimal(mean(slot.own, (day) => day.visitors / (day.to - day.from)))}</dd><dt>On shift</dt><dd>{decimal(mean(slot.own, (day) => day.staff))}</dd></dl><Part title="Each open day">{days(slot.own, 5)}</Part></Panel>;
  } else if (chosen === 'trained') {
    const row = trainings.find((item) => item.name === picked) ?? trainings[0];
    picture = <Picture title="Trained people who used the machine" legend={<Keys items={[['box', 'Used it in the last 4 weeks'], ['soft', 'Used it earlier in the period'], ['empty', 'Did not use it']]} />} note="Used means at least one job of that kind in the period." data={{ head: ['Training', 'Trained', 'Used it', 'Last 4 weeks', 'New in this period'], rows: trainings.map((item) => [item.name, item.total, item.used, item.recent, item.added]) }} format={count}>
      <Levels label="Trained people by last use" selected={row.name} onSelect={setPicked} columns={trainings.map((item) => ({ id: item.name, name: item.name, note: `${count(item.total)} trained`, text: percent((item.used / item.total) * 100), total: item.total, recent: item.recent, earlier: item.used - item.recent }))} /></Picture>;
    panel = <Panel title={row.name} meta="Training"><div className="st-big"><strong>{percent((row.used / row.total) * 100)}</strong><span className="st-change">used it in this period</span></div><dl className="st-facts"><dt>Trained in total</dt><dd>{count(row.total)}</dd><dt>New in this period</dt><dd>{count(row.added)}</dd><dt>Used it in the last 4 weeks</dt><dd>{count(row.recent)}</dd><dt>Used it earlier</dt><dd>{count(row.used - row.recent)}</dd><dt>Did not use it</dt><dd>{count(row.total - row.used)}</dd></dl></Panel>;
  } else {
    const staff = chosen === 'shift'; const key = (item: { weekday: number; hour: number }) => `${item.weekday}-${item.hour}`;
    const most = [...cells].sort((a, b) => (staff ? b.perStaff - a.perStaff : b.average - a.average))[0]; const cell = cells.find((item) => key(item) === picked) ?? most; const old = cellsThen?.find((item) => key(item) === key(cell));
    const hours = [...new Set(cells.map((item) => item.hour))].sort((a, b) => a - b); const weekdays = [...new Set(cells.map((item) => item.weekday))].sort(); const value = (item: typeof cell) => (staff ? item.perStaff : item.average);
    picture = <Picture title={staff ? 'Visitors per person on shift' : 'People in the lab'} go={go} question={staff ? undefined : { measure: 'inside', by: 'weekday', over: 'total' }} note="Average of all open days in the period." data={{ head: ['Weekday', ...hours.map((hour) => `${hour}:00`)], rows: weekdays.map((weekday) => [WEEKDAYS[weekday], ...hours.map((hour) => { const item = cells.find((entry) => entry.weekday === weekday && entry.hour === hour); return item ? value(item) : 'closed'; })]) }} format={decimal}>
      <Heat label="By weekday and hour" rows={weekdays.map((weekday) => WEEKDAYS[weekday])} columns={hours.map((hour) => `${hour}:00`)} selected={key(cell)} onSelect={setPicked} cells={cells.map((item) => ({ key: key(item), row: weekdays.indexOf(item.weekday), column: hours.indexOf(item.hour), value: value(item), text: count(value(item)), title: `${WEEKDAYS[item.weekday]} ${item.hour}:00, ${decimal(item.average)} people on average` }))} /></Picture>;
    panel = <Panel title={`${WEEKDAYS[cell.weekday]}, ${cell.hour}:00 – ${cell.hour + 1}:00`} meta={`${cell.people.length} open days`}><div className="st-big"><strong>{decimal(value(cell))}</strong><Change by={visits} now={value(cell)} then={old ? value(old) : null} /></div><dl className="st-facts"><dt>{staff ? 'People on average' : 'Visitors per person on shift'}</dt><dd>{decimal(staff ? cell.average : cell.perStaff)}</dd><dt>On shift</dt><dd>{decimal(sum(cell.staff) / cell.staff.length)}</dd><dt>Most at once</dt><dd>{cell.most}</dd></dl><Part title="People on each open day"><Bars rows={cell.people.map((people, index) => ({ key: cell.days[index], name: dayMonthLabel(cell.days[index]), value: people, text: String(people) })).reverse()} limit={4} /></Part></Panel>;
  }
  return <Board tab="visitors" figures={figures} chosen={chosen} onChoose={choose} onPick={setPicked} picture={picture} panel={panel} />;
}

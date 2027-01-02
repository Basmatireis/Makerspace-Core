import { useMemo, useState } from 'react';
import { Button, IconButton } from '@carbon/react';
import { ChevronLeft, ChevronRight } from '@carbon/icons-react';
import { addDays, dayMonthLabel, daysBetween, weekStart } from '../src/features/machinelogbook/statistics/period';
import { MACHINES, OUTAGES, TODAY, weekdayOf } from './data';
import { bucketsOf, busyWhileOpen, count, decimal, dimension, hoursText, measure, percent, printersAtOnce, stepOf, sum, WEEKDAYS, within } from './compute';
import { Bars, Columns, Heat, Legend } from './charts';
import { Timeline, weekOf } from './Timeline';
import { at, byHour, dayProfile, machinesDuring, openHoursOf, openOn, overOpenDays, PROFILE_FROM, runsIn, startOf } from './runs';
import { Board, Picture, type TabProps } from './Board';
import { Course, Days, Keys, OpenDayCourse, Rows, timeAxis } from './forms';
import { Change, compareName, Panel, Part } from './parts';
import { useStats } from './store';
import { JobsLink } from './JobsLink';

export function Machines({ go, figure, pick }: TabProps) {
  const { now, then, shift, range, compare, filter, periodName } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'timeline'); const [picked, setPicked] = useState(pick);
  const failure = measure('failure'); const hours = measure('hours');
  const rows = useMemo(() => MACHINES.filter((item) => (!filter.machine?.length || filter.machine.includes(item.id)) && (!filter.process?.length || filter.process.includes(item.process))).map((item) => {
    const own = { jobs: now.jobs.filter((job) => job.machine === item.id), days: now.days }; const old = then && { jobs: then.jobs.filter((job) => job.machine === item.id), days: then.days };
    const out = sum((OUTAGES[item.id] ?? []).map(([from, to]) => { const a = from > range.from ? from : range.from; const b = to < range.to ? to : range.to; return a <= b ? daysBetween(a, b) : 0; }));
    return { ...item, own, ran: hours.value(own), ranBefore: old && hours.value(old), failed: failure.value(own), failedBefore: old && failure.value(old), busy: busyWhileOpen(item.id, now), busyBefore: then && busyWhileOpen(item.id, then), out };
  }), [now, then, range, filter, hours, failure]);
  const printers = useMemo(() => printersAtOnce(now), [now]); const printersThen = useMemo(() => then && printersAtOnce(then), [then]);
  const total = sum(now.days.map((day) => day.to - day.from));
  // The week the timeline opens with: the last one with an open day, or the day another page sent.
  const lastOpen = now.days[now.days.length - 1]?.day ?? range.from;
  const [days, setDays] = useState<string[]>(() => (figure === 'timeline' && pick ? [pick] : weekOf(lastOpen)));
  const shown = days[0] >= weekStart(range.from) && days[days.length - 1] <= addDays(weekStart(range.to), 6) ? days : weekOf(lastOpen);
  const over = useMemo(() => overOpenDays(now.jobs), [now]); const all = over.open + over.around + over.closed;
  const grid = useMemo(() => byHour(now.jobs), [now]); const peak = grid.flatMap((row, weekday) => row.map((value, hour) => ({ weekday, hour, value }))).sort((a, b) => b.value - a.value)[0];
  const figures = [
    { id: 'timeline', group: 'When', label: 'Timeline', value: `${runsIn(shown[0], shown[shown.length - 1], now.jobs).length} runs`, change: <span className="st-change">{shown.length === 1 ? dayMonthLabel(shown[0]) : `${dayMonthLabel(shown[0])} – ${dayMonthLabel(shown[6])}`}</span> },
    { id: 'clock', group: 'When', label: 'By weekday and hour', value: all ? `${WEEKDAYS[peak.weekday].slice(0, 3)} ${peak.hour}:00` : '–', change: <span className="st-change">most machines running</span> },
    { id: 'open', group: 'When', label: 'During open days', value: percent(all ? (over.open / all) * 100 : 0), change: <span className="st-change">of the running time</span> },
    { id: 'hours', group: 'How much', label: 'Running time', value: hours.format(hours.value(now)), change: <Change by={hours} now={hours.value(now)} then={then && hours.value(then)} suffix={false} /> },
    { id: 'out', group: 'How much', label: 'Days out of order', value: count(sum(rows.map((row) => row.out))), change: <span className="st-change">{rows.filter((row) => row.out).length} machines</span> },
    { id: 'free', group: 'How much', label: 'No printer free', value: percent(printers.noneFree), change: <Change by={failure} now={printers.noneFree} then={printersThen && printersThen.noneFree} suffix={false} /> },
  ];
  const perMachine = ['open', 'hours', 'out'];
  const choose = (id: string) => { setChosen(id); if (!perMachine.includes(chosen) || !perMachine.includes(id)) setPicked(undefined); };
  const board = { tab: 'machines', figures, chosen, onChoose: choose, onPick: setPicked };
  const long = (day: string) => `${WEEKDAYS[weekdayOf(day)]}, ${dayMonthLabel(day)} ${day.slice(0, 4)}`;
  const clock = (time: number) => { const hour = ((time % 24) + 24) % 24; return `${Math.floor(hour)}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`; };
  if (chosen === 'timeline') {
    const one = shown.length === 1; const move = (by: number) => { setPicked(undefined); setDays(one ? [addDays(shown[0], by)] : weekOf(addDays(shown[0], by * 7))); };
    const first = weekStart(range.from); const last = addDays(weekStart(range.to), 6); const runs = runsIn(shown[0], shown[shown.length - 1], now.jobs); const run = runs.find((job) => String(job.no) === picked);
    const opens = shown.flatMap((day) => openOn(day) ?? []); const open = one ? opens[0] : undefined; const during = open ? machinesDuring(open) : [];
    return <Board {...board}
      picture={<Picture title={one ? long(shown[0]) : `${dayMonthLabel(shown[0])} – ${dayMonthLabel(shown[6])} ${shown[6].slice(0, 4)}`} when="When the machines ran" hint={one ? 'Select a run to see it.' : 'Select a run to see it, or a day to look at it alone.'} actions={<>
        {one && <Button kind="ghost" size="md" onClick={() => { setPicked(undefined); setDays(weekOf(shown[0])); }}>Whole week</Button>}
        <IconButton kind="ghost" size="md" align="bottom" label="Earlier" disabled={shown[0] <= first} onClick={() => move(-1)}><ChevronLeft /></IconButton><IconButton kind="ghost" size="md" align="bottom" label="Later" disabled={shown[shown.length - 1] >= last} onClick={() => move(1)}><ChevronRight /></IconButton></>}
        legend={<ul className="st-legend"><li><i style={{ background: 'var(--st-solo)' }} />Run</li><li><i style={{ background: 'var(--st-3)' }} />Failed</li><li><i className="st-time__key" />Open day</li><li><i className="st-heat__none" />Out of order</li></ul>}
        data={{ head: ['Machine', 'Day', 'Start', 'Hours', 'Outcome', 'Hours while open'], rows: runs.map((job) => [dimension('machine').name(job.machine), job.day, clock(job.start), job.hours, job.outcome, overOpenDays([job]).open]) }} format={(value) => value.toFixed(1)}>
        <Timeline days={shown} jobs={now.jobs} machines={rows} selected={run?.no} onRun={(job) => setPicked(String(job.no))} onDay={(day) => { setPicked(undefined); setDays([day]); }} /></Picture>}
      panel={run ? <Panel title={dimension('machine').name(run.machine)} meta={`${long(run.day)}, ${clock(run.start)}`}><div className="st-big"><strong>{hoursText(run.hours)}</strong><span className="st-change">until {clock(startOf(run) + run.hours)}{startOf(run) + run.hours >= at(run.day, 24) ? ', another day' : ''}</span></div>
          <dl className="st-facts"><dt>While the lab was open</dt><dd>{hoursText(overOpenDays([run]).open)}</dd><dt>Outcome</dt><dd>{run.outcome}</dd>{run.reason && <><dt>Reason</dt><dd>{run.reason}</dd></>}<dt>Material</dt><dd>{dimension('material').name(run.material)}</dd><dt>Charged</dt><dd>{measure('charged').format(run.charged)}</dd></dl><Button kind="tertiary" size="md" onClick={() => setPicked(undefined)}>{one ? 'Back to the day' : 'Back to the week'}</Button></Panel>
        : one ? <Panel title={open ? 'Open day' : 'No open day'} meta={open ? `${open.from}:00 – ${open.to}:00, ${open.visitors} visits` : `${runs.length} runs`}>{open && <Part title="Running while open">{during.length ? <Bars rows={during.map((item) => ({ key: item.id, name: item.name, value: item.hours, text: percent((item.hours / (open.to - open.from)) * 100), note: hoursText(item.hours) }))} /> : <p className="st-quiet">No machine ran.</p>}</Part>}{open && <Button kind="tertiary" size="md" onClick={() => go('visitors', 'each', open.day)}>Visitors of this day</Button>}</Panel>
          : <Panel title="Open days this week" meta={`${opens.length} open days, ${runs.length} runs`}>{opens.length ? <ul className="st-lined">{opens.map((item) => { const ran = machinesDuring(item); return <li key={item.day}><button type="button" onClick={() => setDays([item.day])}><strong>{WEEKDAYS[item.weekday]}, {item.from}:00 – {item.to}:00</strong><small>{ran.length} machines, {hoursText(sum(ran.map((entry) => entry.hours)))} while open, {item.visitors} visits</small></button></li>; })}</ul> : <p className="st-quiet">The lab was closed this week.</p>}</Panel>} />;
  }
  if (chosen === 'clock') {
    const machine = rows.find((item) => item.id === picked); const own = machine ? byHour(machine.own.jobs) : grid; const open = openHoursOf(now);
    const weeks = Math.max(1, daysBetween(range.from, range.to) / 7); const value = (hoursRun: number) => (machine ? Math.min(100, (hoursRun / weeks) * 100) : hoursRun / weeks); const format = (number: number) => (machine ? percent(number) : decimal(number));
    const list = Array.from({ length: 24 }, (_, hour) => hour);
    return <Board {...board}
      picture={<Picture title={machine ? `When ${machine.name} runs` : 'Machines running at once'} note={`${machine ? 'Share of the weeks it ran in that hour' : 'Average over the weeks of the period'}. Underlined hours are open days.`} data={{ head: ['Weekday', ...list.map((hour) => `${hour}:00`)], rows: WEEKDAYS.map((name, weekday) => [name, ...list.map((hour) => value(own[weekday][hour]))]) }} format={format}>
        <Heat label="Running machines by weekday and hour" rows={WEEKDAYS} columns={list.map(String)} cells={WEEKDAYS.flatMap((name, weekday) => list.map((hour) => { const number = value(own[weekday][hour]); return { key: `${weekday}-${hour}`, row: weekday, column: hour, value: number, mark: open.has(`${weekday}-${hour}`), text: machine ? String(Math.round(number)) : number < 0.05 ? '' : number.toFixed(1), title: `${name} ${hour}:00, ${format(number)}${open.has(`${weekday}-${hour}`) ? ', open day' : ''}` }; }))} /></Picture>}
      panel={<Panel title="Machine" meta="Choose one to see when it runs."><ul className="st-lined"><li><button type="button" aria-current={!machine || undefined} onClick={() => setPicked(undefined)}>All machines</button></li>{[...rows].sort((a, b) => b.ran - a.ran).map((item) => { const mine = byHour(item.own.jobs); const top = mine.flatMap((row, weekday) => row.map((number, hour) => ({ number, weekday, hour }))).sort((a, b) => b.number - a.number)[0]; return <li key={item.id}><button type="button" aria-current={machine?.id === item.id || undefined} onClick={() => setPicked(item.id)}>{item.name}<small>{top.number ? `Mostly ${WEEKDAYS[top.weekday]} around ${top.hour}:00` : 'Did not run'}</small></button></li>; })}</ul></Panel>} />;
  }
  if (chosen === 'free') {
    const cells = Object.entries(printers.full).map(([key, [none, all]]) => { const [weekday, hour] = key.split('-').map(Number); return { key, weekday, hour, value: (none / all) * 100 }; });
    const open = [...new Set(cells.map((item) => item.hour))].sort((a, b) => a - b); const weekdays = [...new Set(cells.map((item) => item.weekday))].sort();
    const cell = cells.find((item) => item.key === picked) ?? [...cells].sort((a, b) => b.value - a.value)[0];
    return <Board {...board}
      picture={<Picture title="How often no 3D printer was free" note="Counts every printer, whatever the filters say. A printer that is out of order is not free." data={{ head: ['Weekday', ...open.map((hour) => `${hour}:00`)], rows: weekdays.map((weekday) => [WEEKDAYS[weekday], ...open.map((hour) => cells.find((item) => item.weekday === weekday && item.hour === hour)?.value ?? 'closed')]) }} format={percent}>
        <Heat label="Share of time without a free printer" selected={cell?.key} onSelect={setPicked} rows={weekdays.map((weekday) => WEEKDAYS[weekday])} columns={open.map((hour) => `${hour}:00`)} cells={cells.map((item) => ({ key: item.key, row: weekdays.indexOf(item.weekday), column: open.indexOf(item.hour), value: item.value, text: `${count(item.value)} %`, title: `${WEEKDAYS[item.weekday]} ${item.hour}:00, no free printer ${percent(item.value)} of the time` }))} /></Picture>}
      panel={<Panel title="Do we need another printer?" meta={cell && `${WEEKDAYS[cell.weekday]}, ${cell.hour}:00: ${percent(cell.value)}`}><div className="st-big"><strong>{count(printers.hours)} h</strong><span className="st-change">of {count(total)} open hours without a free printer</span></div><Part title="Printers running at once"><Bars rows={printers.running.map((value, index) => ({ key: String(index), name: index ? `${index} running` : 'None', value, text: percent(value) }))} /></Part></Panel>} />;
  }
  const looks = {
    hours: { title: 'Running time per machine', value: (row: (typeof rows)[0]) => row.ran, text: (row: (typeof rows)[0]) => hoursText(row.ran), question: { measure: 'hours', by: 'machine', over: 'time' } as const },
    open: { title: 'Running time and open days', value: (row: (typeof rows)[0]) => { const split_ = overOpenDays(row.own.jobs); return row.ran ? (split_.open / row.ran) * 100 : 0; }, text: (row: (typeof rows)[0]) => percent(row.ran ? (overOpenDays(row.own.jobs).open / row.ran) * 100 : 0), question: undefined },
    out: { title: 'Days out of order or in maintenance', value: (row: (typeof rows)[0]) => row.out, text: (row: (typeof rows)[0]) => (row.out ? `${row.out} days` : '–'), question: undefined },
  }; const look = looks[chosen as keyof typeof looks];
  const sorted = [...rows].sort((a, b) => (chosen === 'open' ? b.ran - a.ran : look.value(b) - look.value(a))); const row = rows.find((item) => item.id === picked) ?? sorted[0];
  if (!row) return <Board {...board} picture={<Picture title={look.title}><p className="st-quiet">No machine matches the filters.</p></Picture>} panel={<Panel title="Machine">{null}</Panel>} />;
  const buckets = bucketsOf(range, stepOf(range)); const outages = (OUTAGES[row.id] ?? []).filter(([from, to]) => to >= range.from && from <= range.to);
  const split_ = overOpenDays(row.own.jobs); const openPer = (weekday: number) => sum(now.days.filter((day) => day.weekday === weekday).map((day) => day.to - day.from));
  const courses = new Map(sorted.map((item) => [item.id, { now: buckets.map((bucket) => hours.value(within(item.own, bucket))), then: then && buckets.map((bucket) => hours.value(within({ jobs: then.jobs.filter((job) => job.machine === item.id), days: [] }, bucket, shift))) }]));
  const highest = Math.max(...[...courses.values()].flatMap((item) => [...item.now, ...(item.then ?? [])])); const profiles = new Map(chosen === 'open' ? sorted.map((item) => [item.id, dayProfile(item.own.jobs, now.days)]) : []); const fullest = Math.max(0.01, ...[...profiles.values()].flat().map((item) => item.open + item.around));
  const ranOn = (item: typeof row) => { const days_ = new Set<string>(); for (const job of item.own.jobs) for (let day = job.day; at(day, 0) < startOf(job) + job.hours; day = addDays(day, 1)) days_.add(day); return days_; };
  const draw = (item: typeof row) => (chosen === 'hours' ? <Course buckets={buckets} range={range} values={courses.get(item.id)!.now} before={courses.get(item.id)!.then} top={highest} format={hoursText} names={[periodName, compareName(compare)]} /> : chosen === 'open' ? <OpenDayCourse hours={profiles.get(item.id)!} top={fullest} from={PROFILE_FROM} /> : <Days range={range} ran={ranOn(item)} out={(OUTAGES[item.id] ?? []).filter(([from, to]) => to >= range.from && from <= range.to)} />);
  const longest = chosen === 'open' ? now.days.map((day) => ({ day, hours: machinesDuring(day).find((item) => item.id === row.id)?.hours ?? 0 })).filter((item) => item.hours > 0).sort((a, b) => b.hours - a.hours || b.day.day.localeCompare(a.day.day)).slice(0, 3) : [];
  return <Board {...board}
    picture={<Picture title={look.title} go={go} question={look.question} note={chosen === 'open' ? `An average open day and the night after it: on how many of the ${now.days.length} open days the machine ran in each hour.` : chosen === 'hours' ? `Hours per ${stepOf(range)}, all machines on the same scale.` : undefined} legend={chosen === 'open' ? <Legend items={['While open', 'Before and after']} /> : chosen === 'hours' ? <Legend items={[periodName]} before={then ? compareName(compare) : undefined} /> : <Keys items={[['bad', 'Out of order'], ['soft', 'Ran that day'], ['idle', 'Did not run']]} />} data={{ head: ['Machine', 'Hours', 'While open h', 'In use while open %', 'Days out'], rows: sorted.map((item) => [item.name, item.ran, overOpenDays(item.own.jobs).open, item.busy, item.out]) }} format={(value, column) => (column === 4 ? count(value) : value.toFixed(1))}>
      <Rows selected={row.id} onSelect={setPicked} axis={chosen === 'open' ? [0, 4, 8, 12, 16, 20].map((hour) => ({ at: hour / 24, label: `${(hour + PROFILE_FROM) % 24}:00` })) : timeAxis(range)} rows={sorted.map((item) => ({ id: item.id, name: item.name, sub: item.process, text: look.text(item), draw: draw(item), change: chosen === 'hours' ? <Change by={hours} now={item.ran} then={item.ranBefore} suffix={false} /> : chosen === 'open' ? <span className="st-change">of its {hoursText(item.ran)}</span> : undefined }))} /></Picture>}
    panel={<Panel title={row.name} meta={outages.some(([, to]) => to === TODAY) ? `Out of order now: ${outages.find(([, to]) => to === TODAY)![2]}` : row.process}>
      {chosen === 'open' ? <>
        <div className="st-big"><strong>{percent(row.busy)}</strong><span className="st-change">of the open hours it was running</span></div>
        <Part title="On which open days"><Bars rows={[...split_.weekdays].sort(([a], [b]) => a - b).map(([weekday, value]) => ({ key: String(weekday), name: WEEKDAYS[weekday], value: value / openPer(weekday), text: percent((value / openPer(weekday)) * 100), note: `${hoursText(value)} of ${count(openPer(weekday))} open hours` }))} /></Part>
        <Part title="Longest on"><ul className="st-lined">{longest.map(({ day, hours: ran }) => <li key={day.day}><button type="button" onClick={() => { choose('timeline'); setDays([day.day]); }}>{WEEKDAYS[day.weekday]}, {dayMonthLabel(day.day)}<small>{hoursText(ran)} of {day.to - day.from} open hours</small></button></li>)}</ul></Part>
        <dl className="st-facts"><dt>Open days it ran on</dt><dd>{split_.days.size} of {now.days.length}</dd><dt>Before and after</dt><dd>{hoursText(split_.around)}</dd><dt>On other days</dt><dd>{hoursText(split_.closed)}</dd></dl>
      </> : chosen === 'out' ? <>
        <div className="st-big"><strong>{row.out} {row.out === 1 ? 'day' : 'days'}</strong><span className="st-change">out of order or in maintenance</span></div>
        <Part title="When">{outages.length ? <ul className="st-lined">{outages.map(([from, to, why]) => <li key={from}><strong>{why}</strong><small>{dayMonthLabel(from)} – {to === TODAY ? 'today' : dayMonthLabel(to)}</small></li>)}</ul> : <p className="st-quiet">Usable all the time.</p>}</Part>
      </> : <>
        <div className="st-big"><strong>{hoursText(row.ran)}</strong><Change by={hours} now={row.ran} then={row.ranBefore} /></div>
        <Part title={`Hours per ${stepOf(range)}`}><Columns label={`Hours of ${row.name}`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Running time', values: buckets.map((item) => hours.value(within(row.own, item))) }]} format={hoursText} closed={buckets.map((item) => item.closed)} height={140} /></Part>
        <dl className="st-facts"><dt>Runs</dt><dd>{count(row.own.jobs.length)}</dd><dt>Average per week</dt><dd>{hoursText(row.ran / Math.max(1, daysBetween(range.from, range.to) / 7))}</dd><dt>Longest run</dt><dd>{hoursText(Math.max(0, ...row.own.jobs.map((job) => job.hours)))}</dd></dl>
        <JobsLink tab="machines" count={row.own.jobs.length} machine={row.id} />
      </>}
    </Panel>} />;
}

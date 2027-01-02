import { useMemo, useState } from 'react';
import { Button, IconButton } from '@carbon/react';
import { ChevronLeft, ChevronRight } from '@carbon/icons-react';
import { addDays, dayMonthLabel, daysBetween, weekStart } from '../src/features/machinelogbook/statistics/period';
import { MACHINES, OUTAGES, TODAY, weekdayOf } from './data';
import { bucketsOf, busyWhileOpen, count, decimal, dimension, hoursText, measure, percent, printersAtOnce, stepOf, sum, WEEKDAYS, within } from './compute';
import { Bars, Columns, Heat, Legend } from './charts';
import { Day, Week } from './Timeline';
import { at, byHour, hoursOn, machinesDuring, openHoursOf, openOn, overOpenDays, runsIn, startOf, weekOf } from './runs';
import { Board, Picture, Ranking, type TabProps } from './Board';
import { Change, Panel, Part } from './parts';
import { useStats } from './store';

export function Machines({ go, figure, pick }: TabProps) {
  const { now, then, range, filter, showJobs } = useStats();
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
  const perDay = shown.map((day) => { const ran = hoursOn(now.jobs, day); return { day, opening: openOn(day), inside: ran.open, outside: ran.outside }; }); const shownHours = { open: sum(perDay.map((item) => item.inside)), outside: sum(perDay.map((item) => item.outside)) };
  const over = useMemo(() => overOpenDays(now.jobs), [now]); const all = over.open + over.around + over.closed;
  const grid = useMemo(() => byHour(now.jobs), [now]); const peak = grid.flatMap((row, weekday) => row.map((value, hour) => ({ weekday, hour, value }))).sort((a, b) => b.value - a.value)[0];
  const figures = [
    { id: 'timeline', group: 'When', label: shown.length === 1 ? 'Day by day' : 'Week by week', value: hoursText(shownHours.open + shownHours.outside), change: <span className="st-change">{shown.length === 1 ? dayMonthLabel(shown[0]) : `${dayMonthLabel(shown[0])} – ${dayMonthLabel(shown[6])}`}</span> },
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
    const open = one ? openOn(shown[0]) : undefined; const during = open ? machinesDuring(open) : []; const all = shownHours.open + shownHours.outside;
    const [cellMachine, cellDay] = !one && picked?.includes('|') ? picked.split('|') : []; const cellRuns = cellDay ? runsIn(cellDay, cellDay, now.jobs).filter((job) => job.machine === cellMachine) : []; const cellHours = cellDay ? hoursOn(cellRuns, cellDay) : null; const cellOpen = cellDay ? openOn(cellDay) : undefined;
    const show = (day: string, job?: number) => { setPicked(job === undefined ? undefined : String(job)); setDays([day]); };
    const span = (job: (typeof runs)[0]) => `${clock(job.start)} – ${clock(startOf(job) + job.hours)}${startOf(job) + job.hours >= at(job.day, 24) ? ', another day' : ''}`;
    const inOut = (inside: number, outside: number) => <Bars rows={[{ key: 'open', name: 'While the lab was open', value: inside, text: hoursText(inside) }, { key: 'outside', name: 'Outside opening hours', value: outside, text: hoursText(outside), color: 'var(--st-2)' }]} />;
    return <Board {...board}
      picture={<Picture title={one ? `Machines on ${long(shown[0])}` : `Machines, ${dayMonthLabel(shown[0])} – ${dayMonthLabel(shown[6])} ${shown[6].slice(0, 4)}`} note={one ? 'Select a run to see it.' : 'Select hours to see the runs behind them, or a day to see it by the clock.'} actions={<>
        {one && <Button kind="ghost" size="md" onClick={() => { setPicked(undefined); setDays(weekOf(shown[0])); }}>Whole week</Button>}
        <IconButton kind="ghost" size="md" align="bottom" label="Earlier" disabled={shown[0] <= first} onClick={() => move(-1)}><ChevronLeft /></IconButton><IconButton kind="ghost" size="md" align="bottom" label="Later" disabled={shown[shown.length - 1] >= last} onClick={() => move(1)}><ChevronRight /></IconButton></>}
        legend={<ul className="st-legend"><li><i style={{ background: 'var(--st-1)' }} />While the lab was open</li><li><i style={{ background: 'var(--st-2)' }} />Outside opening hours</li>{one && <li><i className="st-time__failed" />Failed</li>}</ul>}
        data={{ head: ['Machine', 'Day', 'Start', 'Hours', 'Outcome', 'Hours while open'], rows: runs.map((job) => [dimension('machine').name(job.machine), job.day, clock(job.start), job.hours, job.outcome, overOpenDays([job]).open]) }} format={(value) => value.toFixed(1)}>
        {one ? <Day day={shown[0]} jobs={now.jobs} machines={rows} selected={run?.no} onRun={(job) => setPicked(String(job.no))} /> : <Week days={shown} jobs={now.jobs} machines={rows} selected={picked} onCell={(id) => setPicked(id === picked ? undefined : id)} onDay={(day) => show(day)} />}</Picture>}
      panel={run && one ? <Panel title={dimension('machine').name(run.machine)} meta={`${long(run.day)}, ${span(run)}`}><div className="st-big"><strong>{hoursText(run.hours)}</strong><span className="st-change">{run.outcome}{run.reason && `, ${run.reason}`}</span></div>
          <Part title="When it ran">{inOut(overOpenDays([run]).open, run.hours - overOpenDays([run]).open)}</Part>
          <dl className="st-facts"><dt>Material</dt><dd>{dimension('material').name(run.material)}</dd><dt>Charged</dt><dd>{measure('charged').format(run.charged)}</dd></dl><Button kind="tertiary" size="md" onClick={() => setPicked(undefined)}>Back to the day</Button></Panel>
        : cellHours && cellDay ? <Panel title={dimension('machine').name(cellMachine)} meta={`${long(cellDay)}, ${cellOpen ? `open ${cellOpen.from}:00 – ${cellOpen.to}:00` : 'no open day'}`}><div className="st-big"><strong>{hoursText(cellHours.open + cellHours.outside)}</strong><span className="st-change">on this day</span></div>
          <Part title="When it ran">{inOut(cellHours.open, cellHours.outside)}</Part>
          <Part title={cellRuns.length === 1 ? '1 run' : `${cellRuns.length} runs`}><ul className="st-lined">{cellRuns.map((job) => <li key={job.no}><button type="button" onClick={() => show(cellDay, job.no)}>{span(job)}<small>{hoursText(job.hours)}, {job.outcome.toLowerCase()}</small></button></li>)}</ul></Part></Panel>
        : one ? <Panel title={open ? `Open ${open.from}:00 – ${open.to}:00` : 'No open day'} meta={open ? `${open.visitors} visits` : 'The lab was closed.'}><div className="st-big"><strong>{hoursText(all)}</strong><span className="st-change">all machines together</span></div>
          <Part title="When they ran">{inOut(shownHours.open, shownHours.outside)}</Part>
          {open && <Part title="Share of the opening hours in use">{during.length ? <Bars limit={4} rows={during.map((item) => ({ key: item.id, name: item.name, value: item.hours, text: percent((item.hours / (open.to - open.from)) * 100) }))} /> : <p className="st-quiet">No machine ran.</p>}</Part>}{open && <Button kind="tertiary" size="md" onClick={() => go('visitors', 'each', open.day)}>Visitors of this day</Button>}</Panel>
          : <Panel title="The whole week" meta={`${runs.length} runs on ${perDay.filter((item) => item.opening).length} open days and the days between`}><div className="st-big"><strong>{hoursText(all)}</strong><span className="st-change">all machines together</span></div>
            <Part title="When they ran">{inOut(shownHours.open, shownHours.outside)}</Part>
            <Part title="Open days"><ul className="st-lined">{perDay.map(({ day, opening, inside, outside }) => opening && <li key={day}><button type="button" onClick={() => show(day)}>{WEEKDAYS[opening.weekday]}, {opening.from}:00 – {opening.to}:00<small>{hoursText(inside)} while open, {hoursText(outside)} outside, {opening.visitors} visits</small></button></li>)}</ul></Part></Panel>} />;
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
  const parts = (item: typeof row) => { const own = overOpenDays(item.own.jobs); return [own.open, own.around, own.closed].map((value) => (item.ran ? (value / item.ran) * 100 : 0)); };
  const longest = chosen === 'open' ? now.days.map((day) => ({ day, hours: machinesDuring(day).find((item) => item.id === row.id)?.hours ?? 0 })).filter((item) => item.hours > 0).sort((a, b) => b.hours - a.hours || b.day.day.localeCompare(a.day.day)).slice(0, 3) : [];
  return <Board {...board}
    picture={<Picture title={look.title} go={go} question={look.question} note={chosen === 'open' ? 'Before and after: the rest of a run that started on an open day, mostly the night.' : undefined} legend={chosen === 'open' ? <Legend items={['While open', 'Before and after', 'On other days']} /> : undefined} data={{ head: ['Machine', 'Hours', 'While open h', 'In use while open %', 'Days out'], rows: sorted.map((item) => [item.name, item.ran, overOpenDays(item.own.jobs).open, item.busy, item.out]) }} format={(value, column) => (column === 4 ? count(value) : value.toFixed(1))}>
      <Ranking selected={row.id} onSelect={setPicked} rows={sorted.map((item) => ({ id: item.id, name: item.name, sub: item.process, value: look.value(item), text: look.text(item), parts: chosen === 'open' ? parts(item) : undefined, change: chosen === 'hours' ? <Change by={hours} now={item.ran} then={item.ranBefore} suffix={false} /> : chosen === 'open' ? <span className="st-change">{hoursText(item.ran)} in all</span> : undefined }))} /></Picture>}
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
        <Button kind="tertiary" size="md" disabled={!row.own.jobs.length} onClick={() => showJobs(`Jobs on ${row.name}`, row.own.jobs)}>Show {count(row.own.jobs.length)} jobs</Button>
      </>}
    </Panel>} />;
}

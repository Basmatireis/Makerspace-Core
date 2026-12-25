import { useMemo, useState } from 'react';
import { Button } from '@carbon/react';
import { WarningAlt } from '@carbon/icons-react';
import { daysBetween } from '../src/features/machinelogbook/statistics/period';
import { MACHINES, OUTAGES, TODAY } from './data';
import { bucketsOf, busyWhileOpen, count, dimension, hoursText, measure, percent, printersAtOnce, split, stepOf, sum, WEEKDAYS, within } from './compute';
import { Bars, Columns, Heat } from './charts';
import { Board, Picture, Ranking, type TabProps } from './Board';
import { Change, Panel, Part } from './parts';
import { useStats } from './store';

export function Machines({ go, figure, pick }: TabProps) {
  const { now, then, range, filter, showJobs } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'hours'); const [picked, setPicked] = useState(pick);
  const failure = measure('failure'); const hours = measure('hours');
  const rows = useMemo(() => MACHINES.filter((item) => (!filter.machine?.length || filter.machine.includes(item.id)) && (!filter.process?.length || filter.process.includes(item.process))).map((item) => {
    const own = { jobs: now.jobs.filter((job) => job.machine === item.id), days: now.days }; const old = then && { jobs: then.jobs.filter((job) => job.machine === item.id), days: then.days };
    const out = sum((OUTAGES[item.id] ?? []).map(([from, to]) => { const a = from > range.from ? from : range.from; const b = to < range.to ? to : range.to; return a <= b ? daysBetween(a, b) : 0; }));
    return { ...item, own, ran: hours.value(own), ranBefore: old && hours.value(old), failed: failure.value(own), failedBefore: old && failure.value(old), busy: busyWhileOpen(item.id, now), busyBefore: then && busyWhileOpen(item.id, then), out };
  }), [now, then, range, filter, hours, failure]);
  const printers = useMemo(() => printersAtOnce(now), [now]); const printersThen = useMemo(() => then && printersAtOnce(then), [then]);
  const total = sum(now.days.map((day) => day.to - day.from));
  const busy = rows.length ? sum(rows.map((row) => row.busy)) / rows.length : 0; const busyThen = then && rows.length ? sum(rows.map((row) => row.busyBefore ?? 0)) / rows.length : null;
  const figures = [
    { id: 'hours', label: 'Machine hours', value: hours.format(hours.value(now)), change: <Change by={hours} now={hours.value(now)} then={then && hours.value(then)} suffix={false} /> },
    { id: 'busy', label: 'In use while open', value: percent(busy), change: <Change by={hours} now={busy} then={busyThen} suffix={false} /> },
    { id: 'failure', label: 'Failed jobs', value: percent(failure.value(now)), change: <Change by={failure} now={failure.value(now)} then={then && failure.value(then)} suffix={false} /> },
    { id: 'out', label: 'Days out of order', value: count(sum(rows.map((row) => row.out))), change: <span className="st-change">{rows.filter((row) => row.out).length} machines</span> },
    { id: 'free', label: 'No printer free', value: percent(printers.noneFree), change: <Change by={failure} now={printers.noneFree} then={printersThen && printersThen.noneFree} suffix={false} /> },
  ];
  const choose = (id: string) => { setChosen(id); if (chosen === 'free' || id === 'free') setPicked(undefined); };
  if (chosen === 'free') {
    const cells = Object.entries(printers.full).map(([key, [none, all]]) => { const [weekday, hour] = key.split('-').map(Number); return { key, weekday, hour, value: (none / all) * 100 }; });
    const open = [...new Set(cells.map((item) => item.hour))].sort((a, b) => a - b); const weekdays = [...new Set(cells.map((item) => item.weekday))].sort();
    const cell = cells.find((item) => item.key === picked) ?? [...cells].sort((a, b) => b.value - a.value)[0];
    return <Board figures={figures} chosen={chosen} onChoose={choose}
      picture={<Picture title="How often no 3D printer was free" note="Counts every printer, whatever the filters say. A printer that is out of order is not free." data={{ head: ['Weekday', ...open.map((hour) => `${hour}:00`)], rows: weekdays.map((weekday) => [WEEKDAYS[weekday], ...open.map((hour) => cells.find((item) => item.weekday === weekday && item.hour === hour)?.value ?? 'closed')]) }} format={percent}>
        <Heat label="Share of time without a free printer" selected={cell?.key} onSelect={setPicked} rows={weekdays.map((weekday) => WEEKDAYS[weekday])} columns={open.map((hour) => `${hour}:00`)} cells={cells.map((item) => ({ key: item.key, row: weekdays.indexOf(item.weekday), column: open.indexOf(item.hour), value: item.value, text: `${count(item.value)} %`, title: `${WEEKDAYS[item.weekday]} ${item.hour}:00, no free printer ${percent(item.value)} of the time` }))} /></Picture>}
      panel={<Panel title="Do we need another printer?" meta={cell && `${WEEKDAYS[cell.weekday]}, ${cell.hour}:00: ${percent(cell.value)}`}><div className="st-big"><strong>{count(printers.hours)} h</strong><span className="st-change">of {count(total)} open hours without a free printer</span></div><Part title="Printers running at once"><Bars rows={printers.running.map((value, index) => ({ key: String(index), name: index ? `${index} running` : 'None', value, text: percent(value) }))} /></Part></Panel>} />;
  }
  const looks = {
    hours: { title: 'Hours per machine', value: (row: (typeof rows)[0]) => row.ran, text: (row: (typeof rows)[0]) => hoursText(row.ran), question: { measure: 'hours', by: 'machine', over: 'time' } as const },
    busy: { title: 'In use while the lab was open', value: (row: (typeof rows)[0]) => row.busy, text: (row: (typeof rows)[0]) => percent(row.busy), question: undefined },
    failure: { title: 'Failed jobs per machine', value: (row: (typeof rows)[0]) => row.failed, text: (row: (typeof rows)[0]) => percent(row.failed), question: { measure: 'failure', by: 'machine', over: 'time' } as const },
    out: { title: 'Days out of order or in maintenance', value: (row: (typeof rows)[0]) => row.out, text: (row: (typeof rows)[0]) => (row.out ? `${row.out} days` : '–'), question: undefined },
  }; const look = looks[chosen as keyof typeof looks];
  const sorted = [...rows].sort((a, b) => look.value(b) - look.value(a)); const row = rows.find((item) => item.id === picked) ?? sorted[0];
  if (!row) return <Board figures={figures} chosen={chosen} onChoose={choose} picture={<Picture title={look.title}><p className="st-quiet">No machine matches the filters.</p></Picture>} panel={<Panel title="Machine">{null}</Panel>} />;
  const buckets = bucketsOf(range, stepOf(range)); const failed = row.own.jobs.filter((job) => job.outcome === 'Failed');
  const reasons = split({ jobs: failed, days: [] }, dimension('reason'), measure('jobs')); const outages = (OUTAGES[row.id] ?? []).filter(([from, to]) => to >= range.from && from <= range.to);
  const change = (item: typeof row) => chosen === 'hours' ? <Change by={hours} now={item.ran} then={item.ranBefore} suffix={false} /> : chosen === 'busy' ? <Change by={hours} now={item.busy} then={item.busyBefore} suffix={false} /> : chosen === 'failure' ? <Change by={failure} now={item.failed} then={item.failedBefore} suffix={false} /> : null;
  return <Board figures={figures} chosen={chosen} onChoose={choose}
    picture={<Picture title={look.title} go={go} question={look.question} data={{ head: ['Machine', 'Hours', 'In use while open %', 'Failed %', 'Days out'], rows: sorted.map((item) => [item.name, item.ran, item.busy, item.failed, item.out]) }} format={(value, column) => (column === 4 ? count(value) : value.toFixed(1))}>
      <Ranking selected={row.id} onSelect={setPicked} rows={sorted.map((item) => ({ id: item.id, name: item.name, sub: item.process, value: look.value(item), share: chosen === 'busy' ? item.busy : undefined, text: look.text(item), mark: chosen === 'failure' && item.failed > 15 && item.own.jobs.length > 20 ? <WarningAlt size={16} aria-label="High" /> : undefined, change: change(item) }))} /></Picture>}
    panel={<Panel title={row.name} meta={outages.some(([, to]) => to === TODAY) ? `Out of order now: ${outages.find(([, to]) => to === TODAY)![2]}` : row.process}>
      {chosen === 'failure' ? <>
        <div className="st-big"><strong>{percent(row.failed)}</strong><Change by={failure} now={row.failed} then={row.failedBefore} /></div>
        <Part title="Why jobs failed"><Bars key={row.id} limit={5} rows={reasons.map((item) => ({ key: item.key, name: item.name, value: item.value, text: String(item.value) }))} onPick={(item) => showJobs(`${item.name}, ${row.name}`, failed.filter((job) => job.reason === item.key))} hint={() => 'Show these jobs'} /></Part>
        <dl className="st-facts"><dt>Material lost</dt><dd>{measure('lost').format(measure('lost').value(row.own))}</dd></dl>
        <Button kind="tertiary" size="md" disabled={!failed.length} onClick={() => showJobs(`Failed jobs, ${row.name}`, failed)}>Show {failed.length} failed jobs</Button>
      </> : chosen === 'out' ? <>
        <div className="st-big"><strong>{row.out} {row.out === 1 ? 'day' : 'days'}</strong><span className="st-change">out of order or in maintenance</span></div>
        <Part title="When">{outages.length ? <ul className="st-lined">{outages.map(([from, to, why]) => <li key={from}><strong>{why}</strong><small>{from.split('-').reverse().slice(0, 2).join('.')}. – {to === TODAY ? 'today' : `${to.split('-').reverse().slice(0, 2).join('.')}.`}</small></li>)}</ul> : <p className="st-quiet">Usable all the time.</p>}</Part>
      </> : <>
        <div className="st-big"><strong>{chosen === 'busy' ? percent(row.busy) : hoursText(row.ran)}</strong>{chosen === 'busy' ? <span className="st-change">of the open hours</span> : <Change by={hours} now={row.ran} then={row.ranBefore} />}</div>
        <Part title={`Hours per ${stepOf(range)}`}><Columns label={`Hours of ${row.name}`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Machine hours', values: buckets.map((item) => hours.value(within(row.own, item))) }]} format={hoursText} closed={buckets.map((item) => item.closed)} height={140} /></Part>
        <dl className="st-facts"><dt>Failed jobs</dt><dd>{percent(row.failed)}</dd><dt>Charged</dt><dd>{measure('charged').format(measure('charged').value(row.own))}</dd></dl>
        <Button kind="tertiary" size="md" disabled={!row.own.jobs.length} onClick={() => showJobs(`Jobs on ${row.name}`, row.own.jobs)}>Show {count(row.own.jobs.length)} jobs</Button>
      </>}
    </Panel>} />;
}

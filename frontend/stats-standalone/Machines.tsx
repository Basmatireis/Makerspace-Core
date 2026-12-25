import { useMemo, useState } from 'react';
import { Button } from '@carbon/react';
import { WarningAlt } from '@carbon/icons-react';
import { StackCard } from '../src/app/components/CardList';
import { daysBetween } from '../src/features/machinelogbook/statistics/period';
import { MACHINES, OUTAGES, TODAY } from './data';
import { bucketsOf, busyWhileOpen, count, dimension, hoursText, measure, percent, printersAtOnce, split, stepOf, sum, WEEKDAYS, within } from './compute';
import { Bars, Columns, Figure, Heat } from './charts';
import { Change, DataList, Panel, Part } from './parts';
import { useStats } from './store';

export function Machines({ pick }: { pick?: string }) {
  const { now, then, range, filter, showJobs } = useStats();
  const [chosen, setChosen] = useState(pick);
  const failure = measure('failure'); const hours = measure('hours');
  const rows = useMemo(() => MACHINES.filter((item) => (!filter.machine?.length || filter.machine.includes(item.id)) && (!filter.process?.length || filter.process.includes(item.process))).map((item) => {
    const own = { jobs: now.jobs.filter((job) => job.machine === item.id), days: now.days }; const old = then && { jobs: then.jobs.filter((job) => job.machine === item.id), days: then.days };
    const out = sum((OUTAGES[item.id] ?? []).map(([from, to]) => { const a = from > range.from ? from : range.from; const b = to < range.to ? to : range.to; return a <= b ? daysBetween(a, b) : 0; }));
    return { ...item, own, ran: hours.value(own), ranBefore: old && hours.value(old), failed: failure.value(own), failedBefore: old && failure.value(old), busy: busyWhileOpen(item.id, now), out };
  }), [now, then, range, filter, hours, failure]);
  const printers = useMemo(() => printersAtOnce(now), [now]);
  const row = rows.find((item) => item.id === chosen) ?? [...rows].sort((a, b) => b.ran - a.ran)[0];
  if (!row) return <StackCard title="Machines"><p className="st-quiet">No machine matches the filters.</p></StackCard>;
  const buckets = bucketsOf(range, stepOf(range));
  const reasons = split({ jobs: row.own.jobs.filter((job) => job.reason), days: [] }, dimension('reason'), measure('jobs'));
  const failedJobs = row.own.jobs.filter((job) => job.outcome === 'Failed');
  const outNow = (OUTAGES[row.id] ?? []).find(([, to]) => to === TODAY);
  const cells = Object.entries(printers.full).map(([key, [none, all]]) => { const [weekday, hour] = key.split('-').map(Number); return { key, weekday, hour, value: (none / all) * 100 }; });
  const hoursOpen = [...new Set(cells.map((item) => item.hour))].sort((a, b) => a - b); const weekdays = [...new Set(cells.map((item) => item.weekday))].sort();
  const showPrinters = rows.some((item) => item.printer) && cells.length > 0;
  return (
    <div className="st-stack">
      <div className="st-split">
        <div className="st-stack">
        <DataList label="Machines" rows={rows} selected={row.id} onSelect={setChosen} columns={[
          { header: 'Machine', cell: (item) => <span className="st-lines"><strong>{item.name}</strong><small>{item.process}</small></span>, value: (item) => item.name, className: 'st-name' },
          { header: 'Hours', cell: (item) => <span className="st-lines"><span>{count(item.ran)}</span><Change by={hours} now={item.ran} then={item.ranBefore} suffix={false} /></span>, value: (item) => item.ran, end: true },
          { header: 'In use while open', cell: (item) => <span className="st-meter st-meter--short"><i><b style={{ inlineSize: `${item.busy}%` }} /></i><span>{percent(item.busy)}</span></span>, value: (item) => item.busy, className: 'st-wide' },
          { header: 'Failed', cell: (item) => <span className="st-warnable">{item.failed > 15 && item.own.jobs.length > 20 && <WarningAlt size={16} aria-label="High" />}{percent(item.failed)}</span>, value: (item) => item.failed, end: true },
          { header: 'Days out', cell: (item) => item.out || '–', value: (item) => item.out, end: true, className: 'st-out' },
        ]} />
        {showPrinters && (
          <Figure title="Do we need another printer?" table={{ head: ['', ...hoursOpen.map((hour) => `${hour}:00`)], rows: weekdays.map((weekday) => [WEEKDAYS[weekday], ...hoursOpen.map((hour) => { const cell = cells.find((item) => item.weekday === weekday && item.hour === hour); return cell ? percent(cell.value) : 'closed'; })]) }}>
            <div className="st-answer"><strong>{percent(printers.noneFree)}</strong><p>of the time the lab was open, no printer was free. That is {count(printers.hours)} of {count(sum(now.days.map((day) => day.to - day.from)))} hours.</p></div>
            <Heat label="Share of time without a free printer" rows={weekdays.map((weekday) => WEEKDAYS[weekday])} columns={hoursOpen.map((hour) => `${hour}:00`)} cells={cells.map((item) => ({ key: item.key, row: weekdays.indexOf(item.weekday), column: hoursOpen.indexOf(item.hour), value: item.value, text: `${count(item.value)} %`, title: `${WEEKDAYS[item.weekday]} ${item.hour}:00, no free printer ${percent(item.value)} of the time` }))} />
            <p className="st-quiet">Percent of each hour without a free printer. Counts every printer, whatever the filters say. A printer that is out of order is not free.</p>
          </Figure>
        )}
        </div>
        <Panel title={row.name} meta={outNow ? `Out of order since 14 Dec: ${outNow[2]}` : row.process}>
          <Part title={`Hours per ${stepOf(range)}`}><Columns label={`Hours of ${row.name}`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Machine hours', values: buckets.map((item) => hours.value(within(row.own, item))) }]} format={hoursText} closed={buckets.map((item) => item.closed)} height={160} /></Part>
          <Part title="Why jobs failed" action={failedJobs.length > 0 && <button type="button" className="st-link" onClick={() => showJobs(`Failed jobs, ${row.name}`, failedJobs)}>Show {failedJobs.length}</button>}><Bars key={row.id} rows={reasons.map((item) => ({ key: item.key, name: item.name, value: item.value, text: String(item.value) }))} onPick={(item) => showJobs(`${item.name}, ${row.name}`, failedJobs.filter((job) => job.reason === item.key))} hint={() => 'Show these jobs'} limit={5} /></Part>
          <dl className="st-facts"><dt>Failed jobs</dt><dd>{percent(row.failed)} <Change by={failure} now={row.failed} then={row.failedBefore} /></dd><dt>Material lost</dt><dd>{measure('lost').format(measure('lost').value(row.own))}</dd><dt>Charged</dt><dd>{measure('charged').format(measure('charged').value(row.own))}</dd></dl>
          <Button kind="tertiary" size="md" disabled={!row.own.jobs.length} onClick={() => showJobs(`Jobs on ${row.name}`, row.own.jobs)}>Show {row.own.jobs.length} jobs</Button>
        </Panel>
      </div>
    </div>
  );
}

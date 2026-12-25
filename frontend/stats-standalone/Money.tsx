import { useState } from 'react';
import { Button } from '@carbon/react';
import { StackCard } from '../src/app/components/CardList';
import { MATERIALS } from './data';
import { bucketsOf, count, decimal, euro, lasts, measure, percent, split, dimension, stepOf, sum, within } from './compute';
import { Bars, Columns } from './charts';
import { Change, DataList, Panel, Part, useNarrow } from './parts';
import { useStats } from './store';

const lastsText = (weeks: number) => (weeks > 26 ? 'More than half a year' : weeks < 1.5 ? 'About 1 week' : `About ${count(weeks)} weeks`);
export function Money({ pick }: { pick?: string }) {
  const { now, then, range, filter, showJobs } = useStats();
  const [chosen, setChosen] = useState(pick ?? 'pla');
  const narrow = useNarrow();
  const { jobs } = now;
  const good = jobs.filter((job) => job.outcome === 'Successful'); const lostJobs = jobs.filter((job) => job.outcome !== 'Successful');
  const list = sum(good.map((job) => job.list)); const charged = measure('charged').value(now); const used = sum(good.map((job) => job.cost)); const lost = measure('lost').value(now); const left = charged - used - lost;
  const steps = [
    { name: 'Calculated prices', value: list, from: 0, total: true }, { name: 'Discounts', value: list - charged, from: charged }, { name: 'Charged', value: charged, from: 0, total: true },
    { name: 'Material in good jobs', value: used, from: charged - used }, { name: 'Material in failed jobs', value: lost, from: left }, { name: 'Left', value: left, from: 0, total: true },
  ];
  const unbilled = jobs.filter((job) => !job.billed && job.charged > 0); const unpaid = jobs.filter((job) => job.billed && !job.paid && job.charged > 0);
  const total = (rows: typeof jobs) => sum(rows.map((job) => job.charged));
  const materials = MATERIALS.filter((item) => !filter.material?.length || filter.material.includes(item.id)).map((item) => {
    const own = jobs.filter((job) => job.material === item.id); const old = then?.jobs.filter((job) => job.material === item.id);
    return { ...item, own, used: sum(own.map((job) => job.amount)), usedBefore: old ? sum(old.map((job) => job.amount)) : null, value: sum(own.map((job) => job.cost)), lost: sum(own.filter((job) => job.outcome !== 'Successful').map((job) => job.cost)), weeks: lasts(item.id).weeks };
  });
  const row = materials.find((item) => item.id === chosen) ?? materials[0];
  const buckets = bucketsOf(range, stepOf(range)); const amount = (value: number) => `${value < 10 ? decimal(value) : count(value)} ${row.unit}`;
  const enough = Math.max(0, Math.ceil(lasts(row.id).perWeek * 10 + row.minimum - row.stock));
  const groups = split(now, dimension('group'), measure('charged'));
  return (
    <div className="st-stack">
      <div className="st-two">
        <StackCard title="From price to what is left">
          <ul className="st-steps">{steps.map((step) => <li key={step.name} className={step.total ? 'is-total' : ''}><span>{step.name}</span><i><b style={{ insetInlineStart: `${(Math.max(0, step.from) / (list || 1)) * 100}%`, inlineSize: `${(Math.max(0, step.value) / (list || 1)) * 100}%` }} /></i><strong>{step.total ? '' : '−'}{euro(step.value)}</strong></li>)}</ul>
          <p className="st-quiet">Only jobs and their material. Purchases, repairs and electricity are not in here.{lostJobs.length > 0 && <> <button type="button" className="st-link" onClick={() => showJobs('Jobs that lost material', lostJobs)}>Show the {lostJobs.length} jobs that lost material</button></>}</p>
        </StackCard>
        <div className="st-stack">
          <StackCard title="Still open">
            <ul className="st-open">
              {([['Finished, not on an order', unbilled], ['Ordered, not paid', unpaid]] as const).map(([name, rows]) => <li key={name}><span><strong>{euro(total(rows))}</strong><span>{name}</span></span><Button kind="ghost" size="sm" disabled={!rows.length} onClick={() => showJobs(name, rows)}>Show {rows.length} jobs</Button></li>)}
            </ul>
          </StackCard>
          <StackCard title="Who it comes from"><Bars rows={groups.map((group) => ({ key: group.key, name: group.name, value: group.value, text: `${euro(group.value)}, ${percent(charged ? (group.value / charged) * 100 : 0)}`, on: filter.group?.includes(group.key) }))} onPick={(item) => narrow('group', item.key)} hint={(item) => (item.on ? 'Remove this filter' : `Show only ${item.name}`)} /></StackCard>
        </div>
      </div>
      <section className="st-block"><h2>Material</h2>
        <div className="st-split">
          <DataList label="Material" rows={materials} selected={row.id} onSelect={setChosen} sort={2} columns={[
            { header: 'Material', cell: (item) => <strong>{item.name}</strong>, value: (item) => item.name, className: 'st-name' },
            { header: 'Used', cell: (item) => <span className="st-lines"><span>{count(item.used)} {item.unit}</span><Change by={measure('cost')} now={item.used} then={item.usedBefore} suffix={false} /></span>, value: (item) => item.used, end: true },
            { header: 'Cost', cell: (item) => euro(item.value), value: (item) => item.value, end: true },
            { header: 'Lost', cell: (item) => euro(item.lost), value: (item) => item.lost, end: true },
            { header: 'Stock lasts', cell: (item) => lastsText(item.weeks), value: (item) => item.weeks, className: 'st-lasts' },
          ]} />
          <Panel title={row.name} meta={`${count(row.stock)} ${row.unit} in stock, lasts ${lastsText(row.weeks).toLowerCase()}`}>
            <Part title={`Used per ${stepOf(range)}`}><Columns label={`${row.name} used`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Used', values: buckets.map((item) => sum(within({ jobs: row.own, days: [] }, item).jobs.map((job) => job.amount))) }]} format={amount} closed={buckets.map((item) => item.closed)} height={160} /></Part>
            <dl className="st-facts"><dt>Used per open week</dt><dd>{amount(lasts(row.id).perWeek)}</dd><dt>Order when below</dt><dd>{amount(row.minimum)}</dd><dt>Needed for the next 10 weeks</dt><dd>{enough ? amount(enough) : 'Nothing'}</dd></dl>
            <Button kind="tertiary" size="md" disabled={!row.own.length} onClick={() => showJobs(`Jobs with ${row.name}`, row.own)}>Show {row.own.length} jobs</Button>
          </Panel>
        </div></section>
    </div>
  );
}

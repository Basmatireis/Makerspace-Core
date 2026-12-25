import { useState } from 'react';
import { Button } from '@carbon/react';
import { WarningAlt } from '@carbon/icons-react';
import { MATERIALS, TODAY } from './data';
import { bucketsOf, count, decimal, dimension, euro, lasts, measure, percent, split, stepOf, sum, within } from './compute';
import { Bars, Columns, Legend } from './charts';
import { Board, Picture, Ranking, type TabProps } from './Board';
import { Change, compareName, Panel, Part, useNarrow } from './parts';
import { useStats } from './store';

const lastsText = (weeks: number) => (weeks > 26 ? 'Over half a year' : weeks < 1.5 ? 'About 1 week' : `About ${count(weeks)} weeks`);
const AGES = [['Less than 2 weeks old', 0, 14], ['2 to 8 weeks old', 14, 56], ['Older than 8 weeks', 56, 9999]] as const;
export function Money({ go, figure, pick }: TabProps) {
  const { now, then, shift, range, compare, filter, periodName, showJobs } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'charged'); const [picked, setPicked] = useState<string | undefined>(pick); const narrow = useNarrow();
  const { jobs } = now; const step = stepOf(range); const buckets = bucketsOf(range, step); const material = chosen === 'material' || chosen === 'stock';
  const good = jobs.filter((job) => job.outcome === 'Successful'); const lostJobs = jobs.filter((job) => job.outcome !== 'Successful');
  const chargedBy = measure('charged'); const leftBy = measure('left'); const costBy = measure('cost');
  const list = sum(good.map((job) => job.list)); const charged = chargedBy.value(now); const used = sum(good.map((job) => job.cost)); const lost = measure('lost').value(now); const left = charged - used - lost;
  const age = (day: string) => (Date.parse(TODAY) - Date.parse(day)) / 86_400_000; const total = (rows: typeof jobs) => sum(rows.map((job) => job.charged));
  const open = [['Not on an order', jobs.filter((job) => !job.billed && job.charged > 0)], ['Ordered, not paid', jobs.filter((job) => job.billed && !job.paid && job.charged > 0)]] as const;
  const openAll = open.flatMap(([, rows]) => rows); const ages = open.flatMap(([name, rows]) => AGES.map(([when, from, to]) => { const own = rows.filter((job) => age(job.day) >= from && age(job.day) < to); return { id: `${name} ${when}`, name, sub: when, own, value: total(own) }; })).filter((item) => item.own.length);
  const materials = MATERIALS.filter((item) => !filter.material?.length || filter.material.includes(item.id)).map((item) => { const own = jobs.filter((job) => job.material === item.id); const old = then?.jobs.filter((job) => job.material === item.id); return { ...item, own, used: sum(own.map((job) => job.amount)), value: sum(own.map((job) => job.cost)), before: old ? sum(old.map((job) => job.cost)) : null, lost: sum(own.filter((job) => job.outcome !== 'Successful').map((job) => job.cost)), weeks: lasts(item.id).weeks }; });
  const low = materials.filter((item) => item.weeks < 4.5);
  const figures = [
    { id: 'charged', label: 'Charged', value: euro(charged), change: <Change by={chargedBy} now={charged} then={then && chargedBy.value(then)} suffix={false} /> },
    { id: 'left', label: 'Left after material', value: euro(left), change: <Change by={leftBy} now={left} then={then && leftBy.value(then)} suffix={false} /> },
    { id: 'open', label: 'Not paid yet', value: euro(total(openAll)), change: <span className="st-change">{count(openAll.length)} jobs</span> },
    { id: 'material', label: 'Material cost', value: euro(costBy.value(now)), change: <Change by={costBy} now={costBy.value(now)} then={then && costBy.value(then)} suffix={false} /> },
    { id: 'stock', label: 'Running low', value: `${low.length} ${low.length === 1 ? 'material' : 'materials'}`, change: <span className="st-change">last about 4 weeks or less</span> },
  ];
  const choose = (id: string) => { setChosen(id); const stays = material && (id === 'material' || id === 'stock'); if (!stays) setPicked(undefined); };
  let picture; let panel;
  if (chosen === 'charged') {
    const at = buckets.findIndex((item) => item.key === picked); const bucket = buckets[at]; const part = bucket ? within(now, bucket) : now; const values = buckets.map((item) => chargedBy.value(within(now, item))); const before = then && buckets.map((item) => chargedBy.value(within(then, item, shift)));
    const groups = split(part, dimension('group'), chargedBy); const all = chargedBy.value(part);
    picture = <Picture title={`Charged per ${step}`} go={go} question={{ measure: 'charged', by: 'group', over: 'time' }} note={chargedBy.hint} legend={before ? <Legend items={[periodName]} before={compareName(compare)} events={buckets.some((item) => item.events.length)} /> : undefined} data={{ head: ['Period', 'Charged', ...(before ? [compareName(compare)] : [])], rows: buckets.map((item, index) => [item.title, values[index], ...(before ? [before[index]] : [])]) }} format={euro}>
      <Columns label={`Charged per ${step}`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Charged', values }]} format={euro} compare={before ?? undefined} compareName={compareName(compare)} closed={buckets.map((item) => item.closed)} events={buckets.map((item) => item.events)} selected={at < 0 ? null : at} onSelect={(index) => setPicked(index === null ? undefined : buckets[index].key)} /></Picture>;
    panel = <Panel title={bucket ? bucket.title : periodName} meta={`${count(part.jobs.length)} jobs`}><div className="st-big"><strong>{euro(all)}</strong><Change by={chargedBy} now={all} then={then && chargedBy.value(bucket ? within(then, bucket, shift) : then)} /></div><Part title="Who it comes from"><Bars rows={groups.map((group) => ({ key: group.key, name: group.name, value: group.value, text: euro(group.value), note: percent(all ? (group.value / all) * 100 : 0), on: filter.group?.includes(group.key) }))} onPick={(item) => narrow('group', item.key)} hint={(item) => (item.on ? 'Remove this filter' : `Show only ${item.name}`)} /></Part></Panel>;
  } else if (chosen === 'left') {
    const steps = [{ name: 'Calculated prices', value: list, from: 0, total: true }, { name: 'Discounts', value: list - charged, from: charged }, { name: 'Charged', value: charged, from: 0, total: true }, { name: 'Material in good jobs', value: used, from: charged - used }, { name: 'Material in failed jobs', value: lost, from: left }, { name: 'Left', value: left, from: 0, total: true }];
    const byMachine = split(now, dimension('machine'), leftBy);
    picture = <Picture title="From the price to what is left" go={go} question={{ measure: 'left', by: 'machine', over: 'total' }} note="Only jobs and their material. Purchases, repairs and electricity are not in here." data={{ head: ['Step', '€'], rows: steps.map((item) => [item.name, item.total ? item.value : -item.value]) }} format={euro}>
      <ul className="st-steps">{steps.map((item) => <li key={item.name} className={item.total ? 'is-total' : ''}><span>{item.name}</span><i><b style={{ insetInlineStart: `${(Math.max(0, item.from) / (list || 1)) * 100}%`, inlineSize: `${(Math.max(0, item.value) / (list || 1)) * 100}%` }} /></i><strong>{item.total ? '' : '−'}{euro(item.value)}</strong></li>)}</ul></Picture>;
    panel = <Panel title="What each machine leaves" meta="Charged minus material"><div className="st-big"><strong>{euro(left)}</strong><Change by={leftBy} now={left} then={then && leftBy.value(then)} /></div><Bars limit={6} rows={byMachine.map((item) => ({ key: item.key, name: item.name, value: item.value, text: euro(item.value) }))} />{lostJobs.length > 0 && <Button kind="tertiary" size="md" onClick={() => showJobs('Jobs that lost material', lostJobs)}>Show {lostJobs.length} jobs that lost material</Button>}</Panel>;
  } else if (chosen === 'open') {
    const row = ages.find((item) => item.id === picked) ?? [...ages].sort((a, b) => b.value - a.value)[0];
    picture = <Picture title="Finished jobs that are not paid" data={{ head: ['State', 'Age', 'Jobs', '€'], rows: ages.map((item) => [item.name, item.sub, item.own.length, item.value]) }} format={(value, column) => (column === 2 ? count(value) : euro(value))}><Ranking selected={row?.id} onSelect={setPicked} rows={ages.map((item) => ({ id: item.id, name: item.name, sub: item.sub, value: item.value, text: euro(item.value), change: <span className="st-change">{item.own.length} jobs</span> }))} /></Picture>;
    panel = row ? <Panel title={row.name} meta={row.sub}><div className="st-big"><strong>{euro(row.value)}</strong><span className="st-change">{row.own.length} jobs</span></div><Part title="Largest"><Bars rows={[...row.own].sort((a, b) => b.charged - a.charged).slice(0, 5).map((job) => ({ key: String(job.no), name: dimension('machine').name(job.machine), value: job.charged, text: euro(job.charged) }))} /></Part><Button kind="tertiary" size="md" onClick={() => showJobs(`${row.name}, ${row.sub.toLowerCase()}`, row.own)}>Show {row.own.length} jobs</Button></Panel> : <Panel title="Not paid yet">{null}</Panel>;
  } else {
    const stock = chosen === 'stock'; const sorted = [...materials].sort((a, b) => (stock ? a.weeks - b.weeks : b.value - a.value)); const row = materials.find((item) => item.id === picked) ?? sorted[0];
    const amount = (value: number) => `${value < 10 ? decimal(value) : count(value)} ${row?.unit}`; const need = row ? Math.max(0, Math.ceil(lasts(row.id).perWeek * 10 + row.minimum - row.stock)) : 0;
    picture = <Picture title={stock ? 'How long the stock lasts' : 'Material cost'} go={go} question={stock ? undefined : { measure: 'cost', by: 'material', over: 'time' }} note={stock ? 'At the pace of the last eight open weeks, whatever the period.' : costBy.hint} data={{ head: ['Material', 'Used', 'Unit', 'Cost €', 'Lost €', 'In stock', 'Weeks left'], rows: sorted.map((item) => [item.name, item.used, item.unit, item.value, item.lost, item.stock, item.weeks]) }} format={decimal}>
      <Ranking selected={row?.id} onSelect={setPicked} rows={sorted.map((item) => (stock ? { id: item.id, name: item.name, sub: `${count(item.stock)} ${item.unit} in stock`, value: Math.min(26, item.weeks), share: (Math.min(26, item.weeks) / 26) * 100, text: lastsText(item.weeks), mark: item.weeks < 4.5 ? <WarningAlt size={16} aria-label="Running low" /> : undefined } : { id: item.id, name: item.name, sub: `${count(item.used)} ${item.unit}`, value: item.value, text: euro(item.value), change: <Change by={costBy} now={item.value} then={item.before} suffix={false} /> }))} /></Picture>;
    panel = row ? <Panel title={row.name} meta={`${count(row.stock)} ${row.unit} in stock`}><div className="st-big"><strong>{stock ? lastsText(row.weeks) : euro(row.value)}</strong>{stock ? <span className="st-change">{amount(lasts(row.id).perWeek)} used per open week</span> : <Change by={costBy} now={row.value} then={row.before} />}</div>
      <Part title={`Used per ${step}`}><Columns label={`${row.name} used`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Used', values: buckets.map((item) => sum(within({ jobs: row.own, days: [] }, item).jobs.map((job) => job.amount))) }]} format={amount} closed={buckets.map((item) => item.closed)} height={140} /></Part>
      <dl className="st-facts"><dt>Lost in failed jobs</dt><dd>{euro(row.lost)}</dd><dt>To buy for 10 weeks</dt><dd>{need ? amount(need) : 'Nothing'}</dd></dl><Button kind="tertiary" size="md" disabled={!row.own.length} onClick={() => showJobs(`Jobs with ${row.name}`, row.own)}>Show {count(row.own.length)} jobs</Button></Panel> : <Panel title="Material">{null}</Panel>;
  }
  return <Board figures={figures} chosen={chosen} onChoose={choose} picture={picture} panel={panel} />;
}

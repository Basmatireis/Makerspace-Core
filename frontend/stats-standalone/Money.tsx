import { useMemo, useState } from 'react';
import { Button } from '@carbon/react';
import { ChevronDown, ChevronRight } from '@carbon/icons-react';
import { addDays, dayMonthLabel } from '../src/features/machinelogbook/statistics/period';
import { FIRST_DAY, TODAY } from './data';
import { bucketsOf, count, decimal, dimension, euro, hoursText, measure, percent, split, stepOf, sum } from './compute';
import { Bars, Columns, Legend } from './charts';
import { Board, Picture, type TabProps } from './Board';
import { Blocks, Keys, Spots } from './forms';
import { Flow } from './Flow';
import { articleTree, between, filtered, incomeOf, ledgerOf, sourcesOf, spentOf, spentOn, type Node } from './ledger';
import { Change, Panel, Part, useNarrow } from './parts';
import { useStats } from './store';
import { JobsLink } from './JobsLink';

const AGES = [['Less than 2 weeks old', 0, 14], ['2 to 8 weeks old', 14, 56], ['Older than 8 weeks', 56, 9999]] as const;
const signed = (value: number) => `${value > 0 ? '+' : ''}${euro(value)}`;
export function Money({ go, figure, pick }: TabProps) {
  const { now, then, shift, range, filter, periodName } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'flow'); const [picked, setPicked] = useState<string | undefined>(pick); const narrow = useNarrow();
  const [opened, setOpened] = useState<string[]>([]);
  const ledger = useMemo(() => ledgerOf(range, now.jobs, filter), [range, now, filter]);
  const old = useMemo(() => (then && addDays(range.from, -shift) >= FIRST_DAY ? ledgerOf({ from: addDays(range.from, -shift), to: addDays(range.to, -shift) }, then.jobs, filter) : null), [then, range, shift, filter]);
  const tree = useMemo(() => articleTree(ledger), [ledger]);
  const { jobs } = now; const step = stepOf(range); const buckets = bucketsOf(range, step); const charged = measure('charged'); const cost = measure('cost'); const perHour = measure('perhour');
  const income = incomeOf(ledger); const spent = spentOf(ledger); const spending = spentOn(ledger.purchases);
  const age = (day: string) => (Date.parse(TODAY) - Date.parse(day)) / 86_400_000; const total = (rows: typeof jobs) => sum(rows.map((job) => job.charged));
  const open = [['Not on an order', jobs.filter((job) => !job.billed && job.charged > 0)], ['Ordered, not paid', jobs.filter((job) => job.billed && !job.paid && job.charged > 0)]] as const;
  const openAll = open.flatMap(([, rows]) => rows); const ages = open.flatMap(([name, rows]) => AGES.map(([when, from, to]) => { const own = rows.filter((job) => age(job.day) >= from && age(job.day) < to); return { id: `${name} ${when}`, name, sub: when, own, value: total(own), from: [range.from, addDays(TODAY, 1 - to)].sort()[1], to: [range.to, addDays(TODAY, -from)].sort()[0] }; })).filter((item) => item.own.length);
  const machines = split(now, dimension('machine'), charged); const groups = split(now, dimension('group'), charged); const firstGroup = [...groups].sort((a, b) => b.value - a.value)[0];
  const figures = [
    { id: 'flow', group: 'Overall', label: 'Income and expenses', value: signed(income - spent), change: <span className="st-change">{euro(income)} in, {euro(spent)} out</span> },
    { id: 'spent', group: 'Overall', label: 'What it was spent on', value: euro(spent), change: <Change by={cost} now={spent} then={old && spentOf(old)} suffix={false} /> },
    { id: 'open', group: 'Overall', label: 'Not paid yet', value: euro(total(openAll)), change: <span className="st-change">{count(openAll.length)} jobs</span> },
    { id: 'articles', group: 'What brought in how much', label: 'Articles and variants', value: euro(sum(tree.map((item) => item.income))), change: <span className="st-change">{tree[0] ? `most: ${tree[0].name}` : ' '}</span> },
    { id: 'machines', group: 'What brought in how much', label: 'Machines', value: euro(charged.value(now)), change: <span className="st-change">{machines[0] ? `most: ${machines[0].name}` : ' '}</span> },
    { id: 'groups', group: 'What brought in how much', label: 'Pricing groups', value: firstGroup ? percent((firstGroup.value / (charged.value(now) || 1)) * 100) : '–', change: <span className="st-change">{firstGroup ? `from ${firstGroup.name}` : ' '}</span> },
  ];
  const choose = (id: string) => { setChosen(id); setPicked(undefined); };
  const scope = filtered(filter) ? ' Purchases and articles sold directly have no machine and no pricing group, so they only follow the filter for material.' : '';
  let picture; let panel;
  if (chosen === 'flow') {
    const rows = buckets.map((item) => { const own = between(ledger, item.from, item.to); return { ...item, own, income: incomeOf(own), spent: spentOf(own) }; });
    const bucket = rows.find((item) => item.key === picked); const own = bucket?.own ?? ledger; const inn = incomeOf(own); const out = spentOf(own);
    picture = <Picture title={`Income and expenses per ${step}`} note={`Income: jobs and articles sold, by the day they were made. Expenses: purchases by the day they were bought.${scope}`} legend={<Legend items={['Income', 'Expenses']} />} data={{ head: ['Period', 'Income €', 'Expenses €', 'Result €'], rows: rows.map((item) => [item.title, item.income, item.spent, item.income - item.spent]) }} format={euro}>
      <Flow rows={rows} selected={bucket?.key} onSelect={(key) => setPicked(key === picked ? undefined : key)} /></Picture>;
    panel = <Panel title={bucket ? bucket.title : periodName}><div className="st-big"><strong>{signed(inn - out)}</strong>{bucket || !old ? <span className="st-change">{euro(inn)} in, {euro(out)} out</span> : <Change by={charged} now={inn - out} then={incomeOf(old) - spentOf(old)} />}</div>
      <Part title={`Income ${euro(inn)}`}><Bars rows={sourcesOf(own).map((item) => ({ key: item.name, name: item.name, value: item.value, text: euro(item.value) }))} /></Part>
      <Part title={`Expenses ${euro(out)}`}>{out ? <Bars limit={4} rows={spentOn(own.purchases).map((item) => ({ key: item.id, name: item.name, value: item.value, text: euro(item.value) }))} /> : <p className="st-quiet">Nothing was bought.</p>}</Part></Panel>;
  } else if (chosen === 'spent') {
    const row = spending.find((item) => item.id === picked) ?? spending[0]; const before = old && spentOn(old.purchases);
    picture = <Picture title="What the money was spent on" legend={<Legend items={['Stock', 'Working groups']} />} note={`Stock bought for the inventory, and purchases of the working groups.${scope}`} data={{ head: ['Day', 'Kind', 'For', 'What', 'From', '€'], rows: spending.flatMap((item) => item.rows.map((buy) => [buy.day, buy.kind, item.name, buy.what, buy.article ? buy.from : '', buy.amount])) }} format={euro}>
      <Blocks label="Expenses" selected={row?.id} onSelect={setPicked} blocks={spending.map((item) => ({ id: item.id, name: item.name, value: item.value, text: euro(item.value), note: `${percent((item.value / spent) * 100)} of all expenses`, color: item.kind === 'Stock' ? 'var(--st-1)' : 'var(--st-2)', change: <Change by={cost} now={item.value} then={before ? (before.find((entry) => entry.id === item.id)?.value ?? 0) : null} suffix={false} /> }))} /></Picture>;
    panel = row ? <Panel title={row.name} meta={row.kind === 'Stock' ? 'Bought for the stock' : 'Purchases of this working group'}><div className="st-big"><strong>{euro(row.value)}</strong><span className="st-change">{percent((row.value / spent) * 100)} of all expenses</span></div>
      <Part title="Latest purchases"><ul className="st-lined">{[...row.rows].reverse().slice(0, 7).map((buy, index) => <li key={index} className="st-pair"><strong>{buy.what}</strong><span>{euro(buy.amount)}</span><small>{dayMonthLabel(buy.day)} {buy.day.slice(0, 4)}{buy.article ? `, ${buy.from}` : ''}</small></li>)}</ul></Part></Panel> : <Panel title="Expenses"><p className="st-quiet">Nothing was bought in this period.</p></Panel>;
  } else if (chosen === 'articles') {
    const all = tree.flatMap((type) => [type, ...type.children.flatMap((variant) => [variant, ...variant.children])]); const row = all.find((item) => item.id === picked) ?? tree[0];
    const shown = all.filter((item) => item.level === 0 || (opened.includes(item.id.split('/')[0]) && (item.level === 1 || opened.includes(item.parent!)))); const top = Math.max(1, ...tree.map((item) => item.income));
    const press = (item: Node) => { const on = item.id === row?.id; setPicked(item.id); if (item.children.length && (on || !opened.includes(item.id))) setOpened(opened.includes(item.id) ? opened.filter((id) => id !== item.id) : [...opened, item.id]); };
    const buys = row ? [...row.own.purchases].reverse() : []; const sold = row ? sum(row.own.sales.map((sale) => sale.charged)) : 0;
    picture = <Picture title="Income per article and variant" legend={<Keys items={[['box', 'Left after the cost'], ['idle', 'Cost of the material', 'var(--st-other)']]} />} note={`The material in jobs and what was sold directly, without machine time. Cost is the purchase price of what was used.${scope}`} data={{ head: ['Article', 'In', 'Income €', 'Cost €', 'Left €', 'Bought €'], rows: all.map((item) => [item.name, item.level ? item.path : '', item.income, item.cost, item.income - item.cost, item.bought]) }} format={euro}>
      <div className="st-tree"><div className="st-tree__head"><span>Article</span><span /><span>Income</span><span>Cost</span><span>Left</span></div>{shown.map((item) => <button type="button" key={item.id} className={`is-${item.level}`} aria-pressed={item.id === row?.id} aria-expanded={item.children.length ? opened.includes(item.id) : undefined} onClick={() => press(item)}><span>{item.children.length ? opened.includes(item.id) ? <ChevronDown /> : <ChevronRight /> : <svg width={16} height={16} aria-hidden="true" />}{item.name}</span><i><b style={{ inlineSize: `${(Math.max(0, item.income - item.cost) / top) * 100}%` }} /><b className="is-cost" style={{ inlineSize: `${(Math.min(item.income, item.cost) / top) * 100}%` }} /></i><span>{euro(item.income)}</span><span>{euro(item.cost)}</span><span>{euro(item.income - item.cost)}</span></button>)}</div></Picture>;
    panel = row ? <Panel title={row.name} meta={row.path}><div className="st-big"><strong>{euro(row.income)}</strong><span className="st-change">{euro(row.income - row.cost)} left after its cost</span></div>
      <Part title={`Income per ${step}`}><Columns label={`Income from ${row.name}`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Income', values: buckets.map((item) => { const own = between(row.own, item.from, item.to); return sum(own.jobs.map((job) => job.charged - job.time)) + sum(own.sales.map((sale) => sale.charged)); }) }]} format={euro} closed={buckets.map((item) => item.closed)} height={140} /></Part>
      <dl className="st-facts"><dt>In jobs</dt><dd>{euro(row.income - sold)}</dd><dt>Sold directly</dt><dd>{euro(sold)}</dd><dt>Used and sold</dt><dd>{row.amount < 10 ? decimal(row.amount) : count(row.amount)} {row.unit}</dd><dt>Bought in this period</dt><dd>{euro(row.bought)}</dd>{buys[0] && <><dt>Last purchase</dt><dd>{dayMonthLabel(buys[0].day)}, {euro(buys[0].amount)}</dd></>}</dl>
      <JobsLink tab="money" count={row.own.jobs.length} more={[{ key: 'article', ids: [row.id] }]} /></Panel> : <Panel title="Articles">{null}</Panel>;
  } else if (chosen === 'machines') {
    const row = machines.find((item) => item.key === picked) ?? machines[0]; const before = then && split(then, dimension('machine'), charged); const time = (data: typeof now) => sum(data.jobs.map((job) => job.time));
    picture = <Picture title="Income per machine" go={go} question={{ measure: 'charged', by: 'machine', over: 'time' }} note={charged.hint} legend={<Legend items={['Machine time', 'Material']} />} data={{ head: ['Machine', 'Income €', 'Machine time €', 'Material €', 'Hours', '€ per hour', 'Material cost €', 'Left €'], rows: machines.map((item) => [item.name, item.value, time(item.data), item.value - time(item.data), measure('hours').value(item.data), perHour.value(item.data), cost.value(item.data), item.value - cost.value(item.data)]) }} format={decimal}>
      <Blocks label="Income per machine" selected={row?.key} onSelect={setPicked} blocks={machines.map((item) => ({ id: item.key, name: item.name, value: item.value, text: euro(item.value), note: `${euro(perHour.value(item.data))} per hour`, parts: [time(item.data), item.value - time(item.data)], change: <Change by={charged} now={item.value} then={before ? (before.find((entry) => entry.key === item.key)?.value ?? 0) : null} suffix={false} /> }))} /></Picture>;
    panel = row ? <Panel title={row.name} meta={`${percent((row.value / (charged.value(now) || 1)) * 100)} of the income from jobs`}><div className="st-big"><strong>{euro(row.value)}</strong><span className="st-change">{euro(row.value - cost.value(row.data))} left after material</span></div>
      <dl className="st-facts"><dt>Per machine hour</dt><dd>{euro(perHour.value(row.data))}</dd><dt>Per job</dt><dd>{euro(measure('average').value(row.data))}</dd><dt>Running time</dt><dd>{hoursText(measure('hours').value(row.data))}</dd><dt>Material cost</dt><dd>{euro(cost.value(row.data))}</dd></dl>
      <Part title="Who it comes from"><Bars rows={split(row.data, dimension('group'), charged).map((item) => ({ key: item.key, name: item.name, value: item.value, text: euro(item.value) }))} /></Part>
      <JobsLink tab="money" count={row.data.jobs.length} machine={row.key} /></Panel> : <Panel title="Machines">{null}</Panel>;
  } else if (chosen === 'groups') {
    const row = groups.find((item) => item.key === picked) ?? firstGroup; const before = then && split(then, dimension('group'), charged); const list = (data: typeof now) => sum(data.jobs.filter((job) => job.outcome === 'Successful').map((job) => job.list));
    picture = <Picture title="Income per pricing group" go={go} question={{ measure: 'charged', by: 'group', over: 'time' }} note={charged.hint} data={{ head: ['Pricing group', 'Income €', 'Discounts €', 'Material cost €', 'Left €'], rows: groups.map((item) => [item.name, item.value, list(item.data) - item.value, cost.value(item.data), item.value - cost.value(item.data)]) }} format={euro}>
      <Blocks label="Income per pricing group" selected={row?.key} onSelect={setPicked} blocks={groups.map((item) => ({ id: item.key, name: item.name, value: item.value, text: euro(item.value), note: `${percent((item.value / (charged.value(now) || 1)) * 100)}, ${count(item.data.jobs.length)} jobs`, change: <Change by={charged} now={item.value} then={before ? (before.find((entry) => entry.key === item.key)?.value ?? 0) : null} suffix={false} /> }))} /></Picture>;
    panel = row ? <Panel title={row.name} meta={`${percent((row.value / (charged.value(now) || 1)) * 100)} of the income from jobs`}><div className="st-big"><strong>{euro(row.value)}</strong><span className="st-change">{euro(row.value - cost.value(row.data))} left after material</span></div>
      <dl className="st-facts"><dt>Per job</dt><dd>{euro(measure('average').value(row.data))}</dd><dt>Discounts given</dt><dd>{euro(list(row.data) - row.value)}</dd></dl>
      <Part title="On which machines"><Bars limit={5} rows={split(row.data, dimension('machine'), charged).map((item) => ({ key: item.key, name: item.name, value: item.value, text: euro(item.value) }))} /></Part>
      <Button kind="tertiary" size="md" onClick={() => narrow('group', row.key)}>{filter.group?.includes(row.key) ? 'Remove this filter' : `Show only ${row.name}`}</Button></Panel> : <Panel title="Pricing groups">{null}</Panel>;
  } else {
    const row = ages.find((item) => item.id === picked) ?? [...ages].sort((a, b) => b.value - a.value)[0];
    picture = <Picture title="Finished jobs that are not paid" data={{ head: ['State', 'Age', 'Jobs', '€'], rows: ages.map((item) => [item.name, item.sub, item.own.length, item.value]) }} format={(value, column) => (column === 2 ? count(value) : euro(value))}><Spots selected={row?.id} onSelect={setPicked} columns={AGES.map(([when]) => when)} rows={open.map(([name, rows]) => ({ id: name, name, sub: `${euro(total(rows))} in ${count(rows.length)} jobs` }))} spots={ages.map((item) => ({ id: item.id, row: item.name, column: item.sub, value: item.value, text: euro(item.value), note: `${item.own.length} jobs` }))} /></Picture>;
    panel = row ? <Panel title={row.name} meta={row.sub}><div className="st-big"><strong>{euro(row.value)}</strong><span className="st-change">{row.own.length} jobs</span></div><Part title="Largest"><Bars rows={[...row.own].sort((a, b) => b.charged - a.charged).slice(0, 5).map((job) => ({ key: String(job.no), name: dimension('machine').name(job.machine), value: job.charged, text: euro(job.charged) }))} /></Part><JobsLink tab="money" count={row.own.length} from={row.from} to={row.to} billing={row.name === 'Not on an order' ? 'not_on_order' : 'on_order'} more={row.name === 'Not on an order' ? [] : [{ key: 'unpaid', ids: ['yes'] }]} /></Panel> : <Panel title="Not paid yet"><p className="st-quiet">Everything is paid.</p></Panel>;
  }
  return <Board tab="money" figures={figures} chosen={chosen} onChoose={choose} onPick={setPicked} picture={picture} panel={panel} />;
}

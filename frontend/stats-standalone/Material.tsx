import { useState } from 'react';
import { WarningAlt } from '@carbon/icons-react';
import { ARTICLES, MATERIALS, TODAY } from './data';
import { bucketsOf, count, decimal, dimension, euro, lasts, measure, split, stepOf, sum, within } from './compute';
import { Bars, Columns, Heat } from './charts';
import { Board, Picture, type TabProps } from './Board';
import { Blocks, Falling, Fill, Keys, Rows } from './forms';
import { Change, Panel, Part } from './parts';
import { useStats } from './store';
import { JobsLink } from './JobsLink';

const lastsText = (weeks: number) => (weeks > 26 ? 'Over half a year' : weeks < 1.5 ? 'About 1 week' : `About ${count(weeks)} weeks`);
export function Material({ go, figure, pick }: TabProps) {
  const { now, then, range, filter } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'used'); const [picked, setPicked] = useState<string | undefined>(pick);
  const cost = measure('cost'); const lost = measure('lost'); const step = stepOf(range); const buckets = bucketsOf(range, step);
  const all = MATERIALS.filter((item) => !filter.material?.length || filter.material.includes(item.id)).map((item) => { const own = now.jobs.filter((job) => job.material === item.id); const old = then && { jobs: then.jobs.filter((job) => job.material === item.id), days: [] }; const pace = lasts(item.id);
    return { ...item, own, slice: { jobs: own, days: [] }, old, used: sum(own.map((job) => job.amount)), value: sum(own.map((job) => job.cost)), lost: lost.value({ jobs: own, days: [] }), ...pace, need: Math.max(0, Math.ceil(pace.perWeek * 10 + item.minimum - item.stock)) }; });
  const low = all.filter((item) => item.weeks < 4.5); const buy = all.filter((item) => item.need > 0);
  const figures = [
    { id: 'used', group: 'Used', label: 'Material used', value: euro(cost.value(now)), change: <Change by={cost} now={cost.value(now)} then={then && cost.value(then)} suffix={false} /> },
    { id: 'lost', group: 'Used', label: 'Lost in failed jobs', value: euro(lost.value(now)), change: <Change by={lost} now={lost.value(now)} then={then && lost.value(then)} suffix={false} /> },
    { id: 'stock', group: 'Stock', label: 'Running low', value: `${low.length} ${low.length === 1 ? 'material' : 'materials'}`, change: <span className="st-change">last about 4 weeks or less</span> },
    { id: 'buy', group: 'Stock', label: 'To buy for 10 weeks', value: euro(sum(buy.map((item) => item.need * item.cost))), change: <span className="st-change">{buy.length} {buy.length === 1 ? 'material' : 'materials'}</span> },
  ];
  const sorted = (chosen === 'buy' ? buy : all).slice().sort((a, b) => (chosen === 'stock' ? a.weeks - b.weeks : chosen === 'lost' ? b.lost - a.lost : chosen === 'buy' ? b.need * b.cost - a.need * a.cost : b.value - a.value));
  const row = sorted.find((item) => item.id === picked) ?? sorted[0]; const amount = (value: number, unit = row?.unit) => `${value < 10 ? decimal(value) : count(value)} ${unit}`; const bad = row?.own.filter((job) => job.outcome !== 'Successful') ?? [];
  const titles: Record<string, string> = { used: 'Cost of the material used', lost: 'Material lost in failed and cancelled jobs', stock: 'How long the stock lasts', buy: 'What to buy for the next 10 open weeks' };
  const notes: Record<string, string> = { used: cost.hint, lost: lost.hint, stock: 'At the pace of the last eight open weeks, whatever the period.', buy: 'So that the stock lasts 10 open weeks and the minimum is still there. Costs at the last purchase price.' };
  const reasons = split({ jobs: now.jobs.filter((job) => job.outcome !== 'Successful' && all.some((item) => item.id === job.material)), days: [] }, { ...dimension('reason'), id: 'why', of: (job) => job.reason || job.outcome, name: (key) => key }, cost).sort((a, b) => b.value - a.value); const columns = [...reasons.slice(0, 5).map((item) => item.name), ...(reasons.length > 5 ? ['Other reasons'] : [])]; const columnOf = (job: (typeof now.jobs)[0]) => { const name = job.reason || job.outcome; return columns.includes(name) ? name : 'Other reasons'; };
  const WEEKS = 26; const legend = chosen === 'stock' ? <Keys items={[['soft', 'In stock'], ['danger', 'Below the minimum'], ['mean', 'Minimum reached']]} /> : chosen === 'buy' ? <Keys items={[['box', 'In stock'], ['dash', 'To buy'], ['mean', 'Minimum']]} /> : undefined;
  const losing = sorted.filter((item) => item.lost > 0);
  const drawn = chosen === 'used' ? <Blocks label="Cost of the material used" selected={row?.id} onSelect={setPicked} blocks={sorted.map((item) => ({ id: item.id, name: item.name, value: item.value, text: euro(item.value), note: `${count(item.used)} ${item.unit}`, change: <Change by={cost} now={item.value} then={item.old && cost.value(item.old)} suffix={false} /> }))} />
    : chosen === 'lost' ? <Heat tall label="Material lost by reason" onSelect={(key) => setPicked(key.split('|')[0])} rows={losing.map((item) => item.name)} columns={columns} cells={losing.flatMap((item, line) => columns.map((name, column) => { const value = sum(item.own.filter((job) => job.outcome !== 'Successful' && columnOf(job) === name).map((job) => job.cost)); return { key: `${item.id}|${name}`, row: line, column, value, text: value ? euro(value) : '', title: `${item.name}, ${name}: ${euro(value)}` }; }))} />
      : <Rows selected={row?.id} onSelect={setPicked} axis={chosen === 'stock' ? [0, 4, 8, 12, 16, 20].map((week) => ({ at: week / WEEKS, label: week === 0 ? 'Now' : week === 20 ? '20 weeks' : String(week) })) : []} rows={sorted.map((item) => (chosen === 'stock' ? { id: item.id, name: item.name, sub: `${count(item.stock)} ${item.unit} in stock`, text: item.weeks > WEEKS ? '> 26 weeks' : `${count(item.weeks)} ${Math.round(item.weeks) === 1 ? 'week' : 'weeks'}`, mark: item.weeks < 4.5 ? <WarningAlt size={16} aria-label="Running low" /> : undefined, draw: <Falling weeks={item.weeks} low={(item.stock - item.minimum) / (item.perWeek || 1e-9)} end={WEEKS} /> }
        : { id: item.id, name: item.name, sub: `${count(item.stock)} ${item.unit} in stock`, text: amount(item.need, item.unit), change: <span className="st-change">{euro(item.need * item.cost)}</span>, draw: <Fill there={item.stock} minimum={item.minimum} target={item.stock + item.need} /> }))} />;
  return <Board tab="material" figures={figures} chosen={chosen} onChoose={setChosen} onPick={setPicked}
    picture={<Picture title={titles[chosen]} go={go} question={chosen === 'used' || chosen === 'lost' ? { measure: chosen === 'used' ? 'cost' : 'lost', by: 'material', over: 'time' } : undefined} when={chosen === 'stock' || chosen === 'buy' ? `Stock on ${TODAY}` : undefined} note={notes[chosen]} legend={legend} data={{ head: ['Material', 'Unit', 'Used', 'Cost €', 'Lost €', 'In stock', 'Weeks left', 'To buy', 'Costs €'], rows: sorted.map((item) => [item.name, item.unit, item.used, item.value, item.lost, item.stock, item.weeks, item.need, item.need * item.cost]) }} format={decimal}>
      {drawn}</Picture>}
    panel={!row ? <Panel title={titles[chosen]}><p className="st-quiet">Nothing to show.</p></Panel> : <Panel title={row.name} meta={`${count(row.stock)} ${row.unit} in stock`}>
      <div className="st-big"><strong>{chosen === 'stock' ? lastsText(row.weeks) : chosen === 'buy' ? amount(row.need) : chosen === 'lost' ? euro(row.lost) : euro(row.value)}</strong><span className="st-change">{chosen === 'stock' ? `${amount(row.perWeek)} used per open week` : chosen === 'buy' ? `costs about ${euro(row.need * row.cost)}` : chosen === 'lost' ? `in ${bad.length} jobs` : `${amount(row.used)} in ${count(row.own.length)} jobs`}</span></div>
      {chosen === 'lost' ? <><Part title="On which machines"><Bars rows={split({ jobs: bad, days: [] }, dimension('machine'), cost).map((item) => ({ key: item.key, name: item.name, value: item.value, text: euro(item.value) }))} /></Part><Part title="Why"><Bars rows={split({ jobs: bad, days: [] }, dimension('reason'), cost).map((item) => ({ key: item.key, name: item.name, value: item.value, text: euro(item.value) }))} /></Part></> : <>
        <Part title={`Used per ${step}`}><Columns label={`${row.name} used`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Used', values: buckets.map((item) => sum(within(row.slice, item).jobs.map((job) => job.amount))) }]} format={amount} closed={buckets.map((item) => item.closed)} height={140} /></Part>
        <Part title="Which articles"><Bars limit={5} rows={ARTICLES.filter((item) => item.type === row.id).map((item) => ({ key: item.id, name: `${item.variant}, ${item.name}`, value: sum(row.own.filter((job) => job.article === item.id).map((job) => job.amount)) })).filter((item) => item.value).sort((a, b) => b.value - a.value).map((item) => ({ ...item, text: amount(item.value) }))} /></Part>
        {(chosen === 'stock' || chosen === 'buy') && <dl className="st-facts"><dt>Used per open week</dt><dd>{amount(row.perWeek)}</dd><dt>Minimum</dt><dd>{amount(row.minimum)}</dd><dt>To buy for 10 weeks</dt><dd>{row.need ? amount(row.need) : 'Nothing'}</dd></dl>}</>}
      <JobsLink tab="material" count={chosen === 'lost' ? bad.filter((job) => job.outcome === 'Failed').length : row.own.length} what={chosen === 'lost' ? 'failed jobs' : 'jobs'} outcome={chosen === 'lost' ? 'failed' : undefined} more={[{ key: 'material', ids: [row.id] }]} /></Panel>} />;
}

import { useState } from 'react';
import { Button } from '@carbon/react';
import { WarningAlt } from '@carbon/icons-react';
import { ARTICLES, MATERIALS, TODAY } from './data';
import { bucketsOf, count, decimal, dimension, euro, lasts, measure, percent, split, stepOf, sum, within } from './compute';
import { Bars, Columns } from './charts';
import { Board, Picture, Ranking, type TabProps } from './Board';
import { Change, Panel, Part } from './parts';
import { useStats } from './store';

const lastsText = (weeks: number) => (weeks > 26 ? 'Over half a year' : weeks < 1.5 ? 'About 1 week' : `About ${count(weeks)} weeks`);
export function Material({ go, figure, pick }: TabProps) {
  const { now, then, range, filter, showJobs } = useStats();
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
  const text = (item: (typeof all)[0]) => (chosen === 'stock' ? { sub: `${count(item.stock)} ${item.unit} in stock`, value: Math.min(26, item.weeks), share: (Math.min(26, item.weeks) / 26) * 100, text: lastsText(item.weeks), mark: item.weeks < 4.5 ? <WarningAlt size={16} aria-label="Running low" /> : undefined }
    : chosen === 'buy' ? { sub: `${count(item.stock)} ${item.unit} in stock`, value: item.need * item.cost, text: amount(item.need, item.unit), change: <span className="st-change">{euro(item.need * item.cost)}</span> }
      : chosen === 'lost' ? { sub: `${percent(item.value ? (item.lost / item.value) * 100 : 0)} of what was used`, value: item.lost, text: euro(item.lost), change: <Change by={lost} now={item.lost} then={item.old && lost.value(item.old)} suffix={false} /> }
        : { sub: `${count(item.used)} ${item.unit}`, value: item.value, text: euro(item.value), change: <Change by={cost} now={item.value} then={item.old && cost.value(item.old)} suffix={false} /> });
  return <Board tab="material" figures={figures} chosen={chosen} onChoose={setChosen} onPick={setPicked}
    picture={<Picture title={titles[chosen]} go={go} question={chosen === 'used' || chosen === 'lost' ? { measure: chosen === 'used' ? 'cost' : 'lost', by: 'material', over: 'time' } : undefined} when={chosen === 'stock' || chosen === 'buy' ? `Stock on ${TODAY}` : undefined} note={notes[chosen]} data={{ head: ['Material', 'Unit', 'Used', 'Cost €', 'Lost €', 'In stock', 'Weeks left', 'To buy', 'Costs €'], rows: sorted.map((item) => [item.name, item.unit, item.used, item.value, item.lost, item.stock, item.weeks, item.need, item.need * item.cost]) }} format={decimal}>
      <Ranking selected={row?.id} onSelect={setPicked} rows={sorted.map((item) => ({ id: item.id, name: item.name, ...text(item) }))} /></Picture>}
    panel={!row ? <Panel title={titles[chosen]}><p className="st-quiet">Nothing to show.</p></Panel> : <Panel title={row.name} meta={`${count(row.stock)} ${row.unit} in stock`}>
      <div className="st-big"><strong>{chosen === 'stock' ? lastsText(row.weeks) : chosen === 'buy' ? amount(row.need) : chosen === 'lost' ? euro(row.lost) : euro(row.value)}</strong><span className="st-change">{chosen === 'stock' ? `${amount(row.perWeek)} used per open week` : chosen === 'buy' ? `costs about ${euro(row.need * row.cost)}` : chosen === 'lost' ? `in ${bad.length} jobs` : `${amount(row.used)} in ${count(row.own.length)} jobs`}</span></div>
      {chosen === 'lost' ? <><Part title="On which machines"><Bars rows={split({ jobs: bad, days: [] }, dimension('machine'), cost).map((item) => ({ key: item.key, name: item.name, value: item.value, text: euro(item.value) }))} /></Part><Part title="Why"><Bars rows={split({ jobs: bad, days: [] }, dimension('reason'), cost).map((item) => ({ key: item.key, name: item.name, value: item.value, text: euro(item.value) }))} /></Part></> : <>
        <Part title={`Used per ${step}`}><Columns label={`${row.name} used`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: 'Used', values: buckets.map((item) => sum(within(row.slice, item).jobs.map((job) => job.amount))) }]} format={amount} closed={buckets.map((item) => item.closed)} height={140} /></Part>
        <Part title="Which articles"><Bars limit={5} rows={ARTICLES.filter((item) => item.type === row.id).map((item) => ({ key: item.id, name: `${item.variant}, ${item.name}`, value: sum(row.own.filter((job) => job.article === item.id).map((job) => job.amount)) })).filter((item) => item.value).sort((a, b) => b.value - a.value).map((item) => ({ ...item, text: amount(item.value) }))} /></Part>
        {(chosen === 'stock' || chosen === 'buy') && <dl className="st-facts"><dt>Used per open week</dt><dd>{amount(row.perWeek)}</dd><dt>Minimum</dt><dd>{amount(row.minimum)}</dd><dt>To buy for 10 weeks</dt><dd>{row.need ? amount(row.need) : 'Nothing'}</dd></dl>}</>}
      <Button kind="tertiary" size="md" disabled={!(chosen === 'lost' ? bad : row.own).length} onClick={() => showJobs(`${chosen === 'lost' ? 'Failed jobs' : 'Jobs'} with ${row.name}`, chosen === 'lost' ? bad : row.own)}>Show {count((chosen === 'lost' ? bad : row.own).length)} jobs</Button></Panel>} />;
}

import { useState } from 'react';
import { Button, ContentSwitcher, Switch } from '@carbon/react';
import { ArrowRight, Checkmark, Information, WarningAlt } from '@carbon/icons-react';
import { bucketsOf, count, dimensionsOf, findings, measure, split, stepOf, within } from './compute';
import { Bars, Columns, Legend } from './charts';
import { Board, Picture, type Go, type TabProps } from './Board';
import { Change, compareName, Panel, Pick, useNarrow } from './parts';
import { useStats } from './store';

const FIGURES = ['visitors', 'jobs', 'hours', 'failure', 'charged', 'left'];
function StandsOut({ go }: { go: Go }) {
  const { range, filter, compare } = useStats();
  const list = findings(range, filter, compare);
  if (!list.length) return <p className="st-quiet">Nothing unusual in this period.</p>;
  return (
    <ul className="st-found">{list.map((item) => {
      const Icon = item.tone === 'bad' ? WarningAlt : item.tone === 'good' ? Checkmark : Information;
      return <li key={item.id}><button type="button" onClick={() => go(item.go, item.figure, item.pick)}><Icon size={16} className={`st-tone--${item.tone}`} aria-hidden="true" /><span><strong>{item.text}</strong><span>{item.why}</span></span><ArrowRight size={16} aria-hidden="true" /></button></li>;
    })}</ul>
  );
}

export function Overview({ go, figure }: TabProps) {
  const { now, then, shift, range, compare, filter, periodName, showJobs } = useStats();
  const [chosen, setChosen] = useState(figure ?? 'jobs');
  const [picked, setPicked] = useState<string | null>(null);
  const [detail, setDetail] = useState(false);
  const [by, setBy] = useState('machine');
  const narrow = useNarrow();
  const what = measure(chosen); const step = stepOf(range); const buckets = bucketsOf(range, step);
  const at = buckets.findIndex((bucket) => bucket.key === picked); const bucket = at < 0 ? null : buckets[at];
  const values = buckets.map((item) => what.value(within(now, item)));
  const before = then && buckets.map((item) => what.value(within(then, item, shift)));
  const part = bucket ? within(now, bucket) : now; const partBefore = then && (bucket ? within(then, bucket, shift) : then);
  const dims = dimensionsOf(what); const dim = dims.find((item) => item.id === by) ?? dims[0];
  const rows = split(part, dim, what).map((row) => ({ key: row.key, name: row.name, value: row.value, text: what.format(row.value), on: filter[dim.id]?.includes(row.key) }));
  return (
    <Board chosen={chosen} onChoose={setChosen}
      figures={FIGURES.map((id) => { const item = measure(id); const value = item.value(now); return { id, label: item.label, value: item.format(value), change: <Change by={item} now={value} then={then && item.value(then)} suffix={false} /> }; })}
      picture={<Picture title={`${what.label} per ${step}`} go={go} question={{ measure: what.id, by: 'none', over: 'time' }} note={what.hint}
        legend={before ? <Legend items={[periodName]} before={compareName(compare)} events={buckets.some((item) => item.events.length)} /> : undefined}
        data={{ head: [step[0].toUpperCase() + step.slice(1), what.label, ...(before ? [compareName(compare)] : [])], rows: buckets.map((item, index) => [item.title, values[index], ...(before ? [before[index]] : [])]) }} format={what.format}>
        <Columns label={`${what.label} per ${step}. Arrow keys read the values, Enter shows what is behind one.`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: what.label, values }]} format={what.format} compare={before ?? undefined} compareName={compareName(compare)} closed={buckets.map((item) => item.closed)} events={buckets.map((item) => item.events)} selected={at < 0 ? null : at} onSelect={(index) => { setPicked(index === null ? null : buckets[index].key); if (index !== null) setDetail(true); }} />
      </Picture>}
      panel={<Panel title={!detail ? 'What stands out' : bucket ? bucket.title : periodName} top={<ContentSwitcher size="sm" selectedIndex={detail ? 1 : 0} onChange={({ name }) => setDetail(name === 'detail')}><Switch name="found" text="Stands out" /><Switch name="detail" text="Details" /></ContentSwitcher>}
        meta={!detail ? undefined : bucket ? <button type="button" className="st-link" onClick={() => setPicked(null)}>Back to the whole period</button> : `Select a ${step} in the chart to look at it alone.`}>
        {!detail ? <StandsOut go={go} /> : <>
          <div className="st-big"><strong>{what.format(what.value(part))}</strong><Change by={what} now={what.value(part)} then={partBefore && what.value(partBefore)} /></div>
          <Pick id="st-by" label="Split by" value={dim.id} items={dims} onChange={setBy} />
          <Bars key={dim.id} rows={rows} limit={5} onPick={dim.filter ? (row) => narrow(dim.id, row.key) : undefined} hint={(row) => (row.on ? 'Remove this filter' : `Show only ${row.name}`)} />
          {what.source === 'jobs' && <Button kind="tertiary" size="md" disabled={!part.jobs.length} onClick={() => showJobs(`Jobs, ${bucket ? bucket.title : periodName}`, part.jobs)}>Show {count(part.jobs.length)} jobs</Button>}
        </>}
      </Panel>} />
  );
}

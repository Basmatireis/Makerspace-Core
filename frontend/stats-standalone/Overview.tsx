import { useState } from 'react';
import { Button } from '@carbon/react';
import { ArrowRight, Checkmark, Information, WarningAlt } from '@carbon/icons-react';
import { StackCard } from '../src/app/components/CardList';
import { bucketsOf, count, dimensionsOf, findings, measure, split, stepOf, within } from './compute';
import { Bars, Columns, Figure, Legend, Spark } from './charts';
import { Change, compareName, Panel, Pick, useNarrow } from './parts';
import { useStats } from './store';
import { ViewChart } from './Explore';

export const FIGURES = ['visitors', 'jobs', 'hours', 'failure', 'charged', 'left'];
export type Go = (tab: string, pick?: string) => void;

function StandsOut({ go }: { go: Go }) {
  const { range, filter, compare } = useStats();
  const [all, setAll] = useState(false);
  const list = findings(range, filter, compare);
  return (
    <StackCard title="What stands out" action={list.length > 3 && <Button kind="ghost" size="sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</Button>}>
      {list.length ? (
        <ul className="st-found">
          {(all ? list : list.slice(0, 3)).map((item) => {
            const Icon = item.tone === 'bad' ? WarningAlt : item.tone === 'good' ? Checkmark : Information;
            return <li key={item.id}><button type="button" onClick={() => go(item.go, item.pick)}><Icon size={20} className={`st-tone st-tone--${item.tone}`} aria-hidden="true" /><span><strong>{item.text}</strong><span>{item.why}</span></span><ArrowRight size={16} aria-hidden="true" /></button></li>;
          })}
        </ul>
      ) : <p className="st-quiet">Nothing unusual in this period.</p>}
    </StackCard>
  );
}

export function Overview({ go }: { go: Go }) {
  const { now, then, shift, range, compare, filter, periodName, showJobs, views } = useStats();
  const [chosen, setChosen] = useState('jobs');
  const [picked, setPicked] = useState<string | null>(null);
  const [by, setBy] = useState('machine');
  const narrow = useNarrow();
  const what = measure(chosen);
  const buckets = bucketsOf(range, stepOf(range));
  const at = buckets.findIndex((bucket) => bucket.key === picked);
  const bucket = at < 0 ? null : buckets[at];
  const values = buckets.map((item) => what.value(within(now, item)));
  const before = then && buckets.map((item) => what.value(within(then, item, shift)));
  const part = bucket ? within(now, bucket) : now;
  const partBefore = then && (bucket ? within(then, bucket, shift) : then);
  const dims = dimensionsOf(what);
  const dim = dims.find((item) => item.id === by) ?? dims[0];
  const rowsBefore = partBefore && new Map(split(partBefore, dim, what).map((row) => [row.key, row.value]));
  const rows = split(part, dim, what).map((row) => ({ key: row.key, name: row.name, value: row.value, text: what.format(row.value), before: rowsBefore ? rowsBefore.get(row.key) ?? 0 : undefined, on: filter[dim.id]?.includes(row.key) }));
  const step = { day: 'day', week: 'week', month: 'month' }[stepOf(range)];
  const unfiltered = what.source === 'days' && Object.values(filter).some((ids) => ids.length);
  return (
    <div className="st-stack">
      <StandsOut go={go} />
      <div className="st-figures" role="group" aria-label="Key figures">
        {FIGURES.map((id) => {
          const item = measure(id); const value = item.value(now);
          return <button type="button" key={id} aria-pressed={id === chosen} onClick={() => setChosen(id)}><span>{item.label}</span><strong>{item.format(value)}</strong><Change by={item} now={value} then={then && item.value(then)} suffix={false} /><Spark values={buckets.filter((entry) => !entry.closed).map((entry) => item.value(within(now, entry)))} /></button>;
        })}
      </div>
      <div className="st-split">
        <Figure title={`${what.label} per ${step}`} legend={<Legend items={[periodName]} before={before ? compareName(compare) : undefined} events={buckets.some((item) => item.events.length)} />}
          table={{ head: [step[0].toUpperCase() + step.slice(1), what.label, ...(before ? [compareName(compare)] : [])], rows: buckets.map((item, index) => [item.title, what.format(values[index]), ...(before ? [what.format(before[index])] : [])]) }}>
          <Columns label={`${what.label} per ${step}. Arrow keys read the values, Enter shows what is behind one.`} labels={buckets.map((item) => item.label)} titles={buckets.map((item) => item.title)} series={[{ name: what.label, values }]} format={what.format} compare={before ?? undefined} compareName={compareName(compare)} closed={buckets.map((item) => item.closed)} events={buckets.map((item) => item.events)} selected={at < 0 ? null : at} onSelect={(index) => setPicked(index === null ? null : buckets[index].key)} height={500} />
          <p className="st-quiet">{what.hint}{unfiltered && ' Visits do not belong to a machine, so the filters do not change them.'}</p>
        </Figure>
        <Panel title={bucket ? bucket.title : periodName} meta={bucket ? <button type="button" className="st-link" onClick={() => setPicked(null)}>Back to the whole period</button> : `Select a ${step} in the chart to look at it alone.`}>
          <div className="st-big"><span>{what.label}</span><strong>{what.format(what.value(part))}</strong><Change by={what} now={what.value(part)} then={partBefore && what.value(partBefore)} /></div>
          <Pick id="st-by" label="Split by" value={dim.id} items={dims} onChange={setBy} />
          <Bars key={dim.id} rows={rows} onPick={dim.filter ? (row) => narrow(dim.id, row.key) : undefined} hint={(row) => row.on ? 'Remove this filter' : `Show only ${row.name}`} />
          {what.source === 'jobs' && <Button kind="tertiary" size="md" disabled={!part.jobs.length} onClick={() => showJobs(`Jobs, ${bucket ? bucket.title : periodName}`, part.jobs)}>Show {count(part.jobs.length)} jobs</Button>}
        </Panel>
      </div>
      {views.some((view) => view.pinned) && <div className="st-two">{views.filter((view) => view.pinned).map((view) => <ViewChart key={view.id} view={view} title={view.name} height={240} />)}</div>}
    </div>
  );
}

import { useState } from 'react';
import { Button, Modal, TextInput, Toggle } from '@carbon/react';
import { createPortal } from 'react-dom';
import { Copy, Pin, PinFilled, Save, TrashCan } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { weekdayOf } from './data';
import { bucketsOf, dimension, fixedOrder, dimensionsOf, MEASURES, measure, split, stepOf, sum, WEEKDAYS, within, type Slice } from './compute';
import { Bars, Columns, Figure, Legend, type Series } from './charts';
import { compareName, Pick, useNarrow } from './parts';
import { useStats, type View } from './store';

const OVERS = [{ id: 'time', label: 'Over time' }, { id: 'weekday', label: 'By weekday' }, { id: 'hour', label: 'By hour started' }, { id: 'total', label: 'As a total' }];
const NONE = { id: 'none', label: 'Nothing' };
const oversOf = (view: View) => OVERS.filter((item) => item.id !== 'hour' || measure(view.measure).source === 'jobs');

/** The question as a sentence: also the title of the chart, the copy and the saved view. */
export const sentence = (view: View) => { const over = OVERS.find((item) => item.id === view.over)!; return `${measure(view.measure).label}${view.by === 'none' ? '' : ` by ${dimension(view.by).label.toLowerCase()}`}${view.over === 'total' ? '' : `, ${over.label.toLowerCase()}`}`; };

function useAnswer(view: View) {
  const { now, then, shift, range, compare } = useStats();
  const what = measure(view.measure); const dim = view.by === 'none' ? null : dimension(view.by);
  const step = stepOf(range); const buckets = bucketsOf(range, step);
  const axis: { label: string; title: string; of: (data: Slice, old?: boolean) => Slice; closed?: string; events: string[] }[] = view.over === 'time'
    ? buckets.map((bucket) => ({ label: bucket.label, title: bucket.title, closed: bucket.closed, events: bucket.events, of: (data, old) => within(data, bucket, old ? shift : 0) }))
    : view.over === 'weekday' ? [0, 1, 2, 3, 4].map((day) => ({ label: WEEKDAYS[day], title: WEEKDAYS[day], events: [], of: (data) => ({ jobs: data.jobs.filter((job) => weekdayOf(job.day) === day), days: data.days.filter((item) => item.weekday === day) }) }))
      : view.over === 'hour' ? Array.from({ length: 8 }, (_, index) => index + 12).map((hour) => ({ label: `${hour}:00`, title: `${hour}:00 to ${hour + 1}:00`, events: [], of: (data) => ({ jobs: data.jobs.filter((job) => Math.floor(job.start) === hour), days: [] }) }))
        : [{ label: 'Total', title: 'Total', events: [], of: (data) => data }];
  // Four parts keep a colour of their own; the rest is one grey "Other". Rates cannot be summed, so there the four largest stay.
  const parts = dim ? split(now, dim, what) : [];
  const ranked = [...parts].sort((a, b) => (what.rate ? b.data.jobs.length - a.data.jobs.length : b.value - a.value));
  const top = parts.length <= 5 && !what.rate ? parts.slice(0, 4) : ranked.slice(0, 4);
  if (!dim?.order) top.sort((a, b) => fixedOrder(a.key) - fixedOrder(b.key));
  const rest = parts.filter((part) => !top.includes(part));
  const series: Series[] = dim
    ? [...top.map((part) => ({ name: part.name, values: axis.map((item) => { const at = item.of(part.data); return what.rate && !at.jobs.length && !at.days.length ? NaN : what.value(at); }) })), ...(rest.length && !what.rate ? [{ name: 'Other', values: axis.map((item) => sum(rest.map((part) => what.value(item.of(part.data))))) }] : [])]
    : [{ name: what.label, values: axis.map((item) => what.value(item.of(now))) }];
  const before = !dim && then && view.over !== 'total' ? axis.map((item) => what.value(item.of(then, true))) : null;
  const oldParts = dim && then ? new Map(split(then, dim, what).map((part) => [part.key, part.value])) : null;
  const table = view.over === 'total'
    ? { head: [dim?.label ?? '', what.label, ...(then ? [compareName(compare)] : [])], rows: (dim ? parts.map((part) => [part.name, part.value, oldParts?.get(part.key) ?? 0] as const) : [['All', what.value(now), then ? what.value(then) : 0] as const]).map(([name, value, old]) => [name, what.format(value), ...(then ? [what.format(old)] : [])]) }
    : { head: [step[0].toUpperCase() + step.slice(1), ...series.map((item) => item.name), ...(before ? [compareName(compare)] : [])], rows: axis.map((item, index) => [item.title, ...series.map((entry) => Number.isNaN(entry.values[index]) ? '–' : what.format(entry.values[index])), ...(before ? [what.format(before[index])] : [])]) };
  if (view.over === 'weekday') table.head[0] = 'Weekday'; if (view.over === 'hour') table.head[0] = 'Hour started';
  return { what, dim, axis, parts, series, before, oldParts, table, rest: what.rate ? rest.length : 0 };
}

export function ViewChart({ view, title, height = 360, actions }: { view: View; title?: string; height?: number; actions?: React.ReactNode }) {
  const { compare, filter } = useStats(); const narrow = useNarrow();
  const { what, dim, axis, parts, series, before, oldParts, table, rest } = useAnswer(view);
  const total = view.over === 'total';
  return (
    <Figure title={title ?? sentence(view)} table={table} action={actions} legend={!total && (dim || before) ? <Legend items={series.map((item) => item.name)} before={before ? compareName(compare) : undefined} events={axis.some((item) => item.events.length)} /> : undefined}>
      {total
        ? dim ? <Bars limit={12} rows={parts.map((part) => ({ key: part.key, name: part.name, value: part.value, text: what.format(part.value), before: oldParts ? oldParts.get(part.key) ?? 0 : undefined, on: filter[dim.id]?.includes(part.key) }))} onPick={dim.filter ? (row) => narrow(dim.id, row.key) : undefined} hint={(row) => (row.on ? 'Remove this filter' : `Show only ${row.name}`)} /> : <p className="st-single">{what.format(series[0].values[0])}</p>
        : <Columns label={sentence(view)} labels={axis.map((item) => item.label)} titles={axis.map((item) => item.title)} series={series} lines={Boolean(dim && what.rate)} format={what.format} compare={before ?? undefined} compareName={compareName(compare)} closed={axis.map((item) => item.closed)} events={axis.map((item) => item.events)} height={height} />}
      {rest > 0 && !total && <p className="st-quiet">The four with the most jobs. “As a total” shows all. Weeks without jobs are left out.</p>}
    </Figure>
  );
}

const QUESTIONS: Omit<View, 'id'>[] = [
  { name: 'Which hours bring the most jobs?', measure: 'jobs', by: 'none', over: 'hour' },
  { name: 'What does each machine earn?', measure: 'left', by: 'machine', over: 'total' },
  { name: 'Where is material lost?', measure: 'lost', by: 'reason', over: 'total' },
];
export function Explore() {
  const { views, setViews } = useStats(); const notify = useNotify();
  const [view, setView] = useState<View>({ id: '', name: '', measure: 'jobs', by: 'process', over: 'time' });
  const [naming, setNaming] = useState<{ name: string; shared: boolean } | null>(null);
  const answer = useAnswer(view);
  const change = (patch: Partial<View>) => setView((old) => {
    const next = { ...old, ...patch, id: '', name: '' }; const what = measure(next.measure);
    if (next.by !== 'none' && !dimensionsOf(what).some((item) => item.id === next.by)) next.by = 'none';
    if (!oversOf(next).some((item) => item.id === next.over)) next.over = 'time';
    if (next.over === next.by) next.by = 'none';
    return next;
  });
  const dims = dimensionsOf(measure(view.measure)).filter((item) => item.id !== view.over);
  const saved = views.find((item) => item.id === view.id);
  const patch = (id: string, value: Partial<View>) => setViews((all) => all.map((item) => (item.id === id ? { ...item, ...value } : item)));
  const copy = () => { const text = [answer.table.head, ...answer.table.rows].map((row) => row.join('\t')).join('\n'); navigator.clipboard.writeText(text).then(() => notify({ kind: 'success', title: 'Table copied', subtitle: 'Paste it into a spreadsheet.' }), () => notify({ kind: 'error', title: 'The browser did not allow copying' })); };
  const open = (item: View) => setView(item);
  const group = (title: string, items: View[]) => items.length > 0 && <div key={title}><h3>{title}</h3><ul>{items.map((item) => <li key={item.id || item.name}><button type="button" aria-current={item.id ? view.id === item.id : undefined} onClick={() => open(item)}>{item.name}{item.pinned && <PinFilled size={16} aria-label="On the overview" />}</button></li>)}</ul></div>;
  return (
    <div className="st-explore">
      <nav aria-label="Views">
        {group('My views', views.filter((item) => !item.shared))}
        {group('Shared with the team', views.filter((item) => item.shared))}
        {group('Ideas', QUESTIONS.map((item) => ({ ...item, id: '' })))}
      </nav>
      <div className="st-stack">
        <div className="st-ask">
          <Pick id="ex-measure" label="Show" items={MEASURES} value={view.measure} onChange={(id) => change({ measure: id })} />
          <Pick id="ex-by" label="Split by" items={[NONE, ...dims]} value={view.by} onChange={(id) => change({ by: id })} />
          <Pick id="ex-over" label="How" items={oversOf(view)} value={view.over} onChange={(id) => change({ over: id as View['over'] })} />
        </div>
        <ViewChart view={view} title={saved?.name} actions={<>
          <Button kind="ghost" size="sm" renderIcon={Copy} onClick={copy}>Copy table</Button>
          {saved ? <><Button kind="ghost" size="sm" renderIcon={saved.pinned ? PinFilled : Pin} onClick={() => { patch(saved.id, { pinned: !saved.pinned }); notify({ kind: 'success', title: saved.pinned ? 'Taken off the overview' : 'Added to the overview' }); }}>{saved.pinned ? 'On the overview' : 'Add to overview'}</Button>{!saved.shared && <Button kind="ghost" size="sm" hasIconOnly iconDescription="Delete view" tooltipPosition="left" renderIcon={TrashCan} onClick={() => { setViews((all) => all.filter((item) => item.id !== saved.id)); setView({ ...view, id: '', name: '' }); }} />}</> : <Button kind="ghost" size="sm" renderIcon={Save} onClick={() => setNaming({ name: view.name || sentence(view), shared: false })}>Save view</Button>}
        </>} />
        <p className="st-quiet">{measure(view.measure).hint}</p>
      </div>
      {createPortal(<Modal open={naming !== null} size="xs" modalHeading="Save view" primaryButtonText="Save" secondaryButtonText="Cancel" primaryButtonDisabled={!naming?.name.trim()} onRequestClose={() => setNaming(null)} onRequestSubmit={() => { if (!naming) return; const next = { ...view, id: `v${Date.now()}`, name: naming.name.trim(), shared: naming.shared }; setViews((all) => [...all, next]); setView(next); setNaming(null); }}>
        <div className="st-stack"><TextInput id="ex-name" labelText="Name" value={naming?.name ?? ''} onChange={(event) => setNaming((old) => old && { ...old, name: event.target.value })} />
          <Toggle id="ex-shared" labelText="Share with everybody who sees Statistics" labelA="No" labelB="Yes" toggled={naming?.shared ?? false} onToggle={(shared) => setNaming((old) => old && { ...old, shared })} /></div>
      </Modal>, document.body)}
    </div>
  );
}

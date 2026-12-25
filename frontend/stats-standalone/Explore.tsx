import { useState } from 'react';
import { Button, Modal, TextInput, Toggle } from '@carbon/react';
import { createPortal } from 'react-dom';
import { DocumentAdd, Save, TrashCan } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { dimensionsOf, MEASURES, measure, percent } from './compute';
import { answerOf, OVERS, sentence, tableOf } from './answer';
import { Columns, Legend } from './charts';
import { Board, Picture, Ranking, type TabProps } from './Board';
import { Change, compareName, Panel, Part, Pick, useNarrow } from './parts';
import { useStats, type View } from './store';
import { newBlock } from './report/model';

const NONE = { id: 'none', label: 'Nothing' };
const oversOf = (view: View) => OVERS.filter((item) => item.id !== 'hour' || measure(view.measure).source === 'jobs');
// Each of these can only be answered here, not on the other tabs.
const IDEAS: Omit<View, 'id'>[] = [
  { name: 'Which hours bring the most jobs?', measure: 'jobs', by: 'process', over: 'hour' },
  { name: 'Who uses which weekday?', measure: 'people', by: 'group', over: 'weekday' },
  { name: 'Which material fails most?', measure: 'failure', by: 'material', over: 'total' },
  { name: 'Do jobs get more expensive?', measure: 'average', by: 'process', over: 'time' },
  { name: 'Where is material lost?', measure: 'lost', by: 'reason', over: 'total' },
];
export function Explore({ go }: TabProps) {
  const data = useStats(); const { now, then, compare, filter, views, setViews, asked: view, ask, addToReport } = data;
  const notify = useNotify(); const narrow = useNarrow();
  const [naming, setNaming] = useState<{ name: string; shared: boolean } | null>(null);
  const answer = answerOf(view, data); const { what, dim, axis, parts, series, before, oldParts, hidden } = answer;
  const change = (patch: Partial<View>) => {
    const next = { ...view, ...patch, id: '', name: '' }; const by = measure(next.measure);
    if (next.by !== 'none' && !dimensionsOf(by).some((item) => item.id === next.by)) next.by = 'none';
    if (!oversOf(next).some((item) => item.id === next.over)) next.over = 'time';
    if (next.over === next.by) next.by = 'none';
    ask(next);
  };
  const dims = dimensionsOf(what).filter((item) => item.id !== view.over);
  const saved = views.find((item) => item.id === view.id); const total = view.over === 'total';
  const list = (items: View[]) => <ul className="st-lined">{items.map((item) => <li key={item.id || item.name}><button type="button" aria-current={(item.id ? view.id === item.id : view.name === item.name) || undefined} onClick={() => ask(item)}>{item.name}</button></li>)}</ul>;
  const report = () => { const name = addToReport({ ...newBlock(total && dim ? 'ranking' : total ? 'figures' : 'chart'), measures: [view.measure], measure: view.measure, by: view.by, over: view.over, text: saved?.name ?? '' }); notify({ kind: 'success', title: `Added to the report “${name}”`, subtitle: 'It is the last block.' }); };
  return <>
    <Board
      top={<div className="st-ask">
        <Pick id="ex-measure" label="Show" items={MEASURES} value={view.measure} onChange={(id) => change({ measure: id })} />
        <Pick id="ex-by" label="Split by" items={[NONE, ...dims]} value={view.by} onChange={(id) => change({ by: id })} />
        <Pick id="ex-over" label="How" items={oversOf(view)} value={view.over} onChange={(id) => change({ over: id as View['over'] })} />
      </div>}
      picture={<Picture title={saved?.name ?? sentence(view)} go={go} data={tableOf(view, answer, then, compareName(compare))} format={what.format}
        note={hidden > 0 ? 'The four with the most jobs. “As a total” shows all.' : what.hint}
        legend={!total && (dim || before) ? <Legend items={series.map((item) => item.name)} before={before ? compareName(compare) : undefined} events={axis.some((item) => item.events.length)} /> : undefined}>
        {!total ? <Columns label={sentence(view)} labels={axis.map((item) => item.label)} titles={axis.map((item) => item.title)} series={series} lines={Boolean(dim && what.rate)} format={what.format} compare={before ?? undefined} compareName={compareName(compare)} closed={axis.map((item) => item.closed)} events={axis.map((item) => item.events)} />
          : dim ? <Ranking onSelect={dim.filter ? (id) => narrow(dim.id, id) : undefined} selected={filter[dim.id]?.[0]} rows={[...parts].sort((a, b) => (dim.order ? 0 : b.value - a.value)).map((part) => ({ id: part.key, name: part.name, sub: what.rate ? undefined : percent((part.value / (what.value(now) || 1)) * 100), value: part.value, text: what.format(part.value), change: <Change by={what} now={part.value} then={oldParts ? oldParts.get(part.key) ?? 0 : null} suffix={false} /> }))} />
            : <div className="st-big"><strong>{what.format(series[0].values[0])}</strong><Change by={what} now={series[0].values[0]} then={then && what.value(then)} /></div>}
      </Picture>}
      panel={<Panel title="Views" meta="A view keeps the question. The numbers follow the period.">
        <div className="st-row">{saved ? <Button kind="tertiary" size="md" renderIcon={TrashCan} onClick={() => { setViews((all) => all.filter((item) => item.id !== saved.id)); ask({ ...view, id: '', name: '' }); }}>Delete view</Button> : <Button kind="tertiary" size="md" renderIcon={Save} onClick={() => setNaming({ name: view.name || sentence(view), shared: false })}>Save view</Button>}<Button kind="ghost" size="md" renderIcon={DocumentAdd} onClick={report}>Add to report</Button></div>
        {views.some((item) => !item.shared) && <Part title="Mine">{list(views.filter((item) => !item.shared))}</Part>}
        {views.some((item) => item.shared) && <Part title="Shared with the team">{list(views.filter((item) => item.shared))}</Part>}
        <Part title="Ideas">{list(IDEAS.map((item) => ({ ...item, id: '' })))}</Part>
      </Panel>} />
    {createPortal(<Modal open={naming !== null} size="xs" modalHeading="Save view" primaryButtonText="Save" secondaryButtonText="Cancel" primaryButtonDisabled={!naming?.name.trim()} onRequestClose={() => setNaming(null)} onRequestSubmit={() => { if (!naming) return; const next = { ...view, id: `v${Date.now()}`, name: naming.name.trim(), shared: naming.shared }; setViews((all) => [...all, next]); ask(next); setNaming(null); }}>
      <div className="st-stack"><TextInput id="ex-name" labelText="Name" value={naming?.name ?? ''} onChange={(event) => setNaming((old) => old && { ...old, name: event.target.value })} />
        <Toggle id="ex-shared" labelText="Share with everybody who sees Statistics" labelA="No" labelB="Yes" toggled={naming?.shared ?? false} onToggle={(shared) => setNaming((old) => old && { ...old, shared })} /></div>
    </Modal>, document.body)}
  </>;
}

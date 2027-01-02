// Every tab looks the same: a row of figures, one picture of the chosen figure, and beside it the details of what is selected.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IconButton } from '@carbon/react';
import { ChartColumn, Checkmark, Csv, DataTable, Explore, Information, WarningAlt } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { findings } from './compute';
import { csvOf, saveFile, slug } from './files';
import { PngButton } from './PngButton';
import { useStats, type View } from './store';

export type Go = (tab: string, figure?: string, pick?: string) => void;
export type TabProps = { figure?: string; pick?: string; go: Go };
export type FigureItem = { id: string; group: string; label: string; value: string; change?: ReactNode };
/** The pages of a tab. They stand in groups; the number on each is its short answer. */
function Figures({ items, chosen, alerts, onChoose }: { items: FigureItem[]; chosen: string; alerts: string[]; onChoose: (id: string) => void }) {
  const groups = [...new Set(items.map((item) => item.group))];
  return <div className="st-groups">{groups.map((group) => { const own = items.filter((item) => item.group === group); return (
    <section key={group} style={{ flexGrow: own.length }}><h2>{group}</h2><div className="st-figures">{own.map((item) => <button type="button" key={item.id} aria-pressed={item.id === chosen} onClick={() => onChoose(item.id)}><span>{item.label}{alerts.includes(item.id) && <WarningAlt size={16} aria-label="Something stands out here" />}</span><strong>{item.value}</strong>{item.change ?? <span className="st-change">&nbsp;</span>}</button>)}</div></section>); })}</div>;
}

export type Data = { head: string[]; rows: (string | number)[][] };
/** The picture: its data as a table, as a file, and as a question in Explore. */
export function Picture({ title, note, hint, legend, data, format = String, question, go, actions, when, children }: { title: string; note?: ReactNode; /** How to use it; not part of a saved picture. */ hint?: string; legend?: ReactNode; data?: Data; format?: (value: number, column: number) => string; question?: Omit<View, 'id' | 'name'>; go?: Go; actions?: ReactNode; /** What the picture says about its time instead of the period. */ when?: string; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false); const section = useRef<HTMLElement>(null);
  const { ask, range } = useStats(); const notify = useNotify();
  const download = () => data && void saveFile(`${slug(title)}-${range.from}-${range.to}.csv`, csvOf([data.head, ...data.rows])).catch(() => notify({ kind: 'info', title: 'Not downloaded' }));
  return (
    <section ref={section} className="st-picture" aria-label={title}>
      <header><h2>{title}</h2><div className="st-row">{actions}
        {question && go && <IconButton kind="ghost" size="md" align="bottom-end" label="Continue in Explore" onClick={() => { ask({ ...question, id: '', name: '' }); go('explore'); }}><Explore /></IconButton>}
        {data && <PngButton of={section} title={title} when={when} />}
        {data && <IconButton kind="ghost" size="md" align="bottom-end" label="Download as CSV" onClick={download}><Csv /></IconButton>}
        {data && <IconButton kind="ghost" size="md" align="bottom-end" label={asTable ? 'Show as picture' : 'Show as table'} onClick={() => setAsTable(!asTable)}>{asTable ? <ChartColumn /> : <DataTable />}</IconButton>}
      </div></header>
      {!asTable && legend}
      <div className="st-picture__body">{asTable && data ? <table className="st-plain"><thead><tr>{data.head.map((name) => <th key={name}>{name}</th>)}</tr></thead><tbody>{data.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{typeof cell === 'number' ? (Number.isNaN(cell) ? '–' : format(cell, column)) : cell}</td>)}</tr>)}</tbody></table> : children}</div>
      {note && <p className="st-quiet">{note}</p>}
      {hint && <p className="st-quiet st-hint">{hint}</p>}
    </section>
  );
}

/** What was open last, so that the way back from the Jobs page leads there. */
export const seen: { tab?: string; figure?: string } = {};
export function Board({ tab, figures, chosen = '', onChoose, onPick, top, picture, panel }: { tab?: string; figures?: FigureItem[]; chosen?: string; onChoose?: (id: string) => void; onPick?: (id: string) => void; top?: ReactNode; picture: ReactNode; panel: ReactNode }) {
  const { range, filter, compare } = useStats();
  useEffect(() => { if (tab) { seen.tab = tab; seen.figure = chosen; } }, [tab, chosen]);
  // What is unusual is said on the page it belongs to.
  const found = useMemo(() => (tab ? findings(range, filter, compare).filter((item) => item.go === tab) : []), [tab, range, filter, compare]);
  const notes = found.filter((item) => item.figure === chosen).slice(0, 2);
  return <div className="st-board">{figures ? <Figures items={figures} chosen={chosen} alerts={found.filter((item) => item.tone === 'bad').map((item) => item.figure)} onChoose={(id) => onChoose?.(id)} /> : top}<div className="st-board__main">{picture}<div className="st-side">
    {notes.length > 0 && <ul className="st-found" aria-label="What stands out">{notes.map((item) => { const Icon = item.tone === 'bad' ? WarningAlt : item.tone === 'good' ? Checkmark : Information; return <li key={item.id}><button type="button" onClick={() => item.pick && onPick?.(item.pick)}><Icon size={16} className={`st-tone--${item.tone}`} aria-hidden="true" /><span><strong>{item.text}</strong><span>{item.why}</span></span></button></li>; })}</ul>}
    {panel}</div></div></div>;
}

export type Rank = { id: string; name: string; sub?: string; value: number; text: string; change?: ReactNode; share?: number; mark?: ReactNode; /** Shares in percent, drawn one after the other in the colours of the legend. */ parts?: number[] };
/** Machines, materials, weekdays, trainings: always the same rows. */
export function Ranking({ rows, selected, onSelect }: { rows: Rank[]; selected?: string; onSelect?: (id: string) => void }) {
  const top = Math.max(1e-9, ...rows.map((row) => row.value));
  if (!rows.length) return <p className="st-quiet">Nothing in this period.</p>;
  return (
    <ul className="st-rank">{rows.map((row) => <li key={row.id}><button type="button" aria-pressed={row.id === selected} onClick={() => onSelect?.(row.id)}>
      <span className="st-lines"><strong>{row.name}</strong>{row.sub && <small>{row.sub}</small>}</span>
      <i>{(row.parts ?? [row.share ?? (row.value / top) * 100]).map((part, index, all) => <b key={index} style={{ inlineSize: `${Math.max(0, part)}%`, background: all.length > 1 ? (index > 1 ? 'var(--st-other)' : `var(--st-${index + 1})`) : undefined }} />)}</i>
      <span className="st-rank__value">{row.mark}{row.text}</span><span className="st-rank__change">{row.change}</span>
    </button></li>)}</ul>
  );
}

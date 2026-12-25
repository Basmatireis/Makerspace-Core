/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: the one layout of every tab and the list that fills it */
// Every tab looks the same: a row of figures, one picture of the chosen figure, and beside it the details of what is selected.
import { useState, type ReactNode } from 'react';
import { IconButton } from '@carbon/react';
import { ChartColumn, Csv, DataTable, Explore } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { csvOf, saveFile, slug } from './files';
import { useStats, type View } from './store';

export type Go = (tab: string, figure?: string, pick?: string) => void;
export type TabProps = { figure?: string; pick?: string; go: Go };
export type FigureItem = { id: string; label: string; value: string; change?: ReactNode };
export function Figures({ items, chosen, onChoose }: { items: FigureItem[]; chosen: string; onChoose: (id: string) => void }) {
  return <div className="st-figures" role="group" aria-label="Key figures">{items.map((item) => <button type="button" key={item.id} aria-pressed={item.id === chosen} onClick={() => onChoose(item.id)}><span>{item.label}</span><strong>{item.value}</strong>{item.change ?? <span className="st-change">&nbsp;</span>}</button>)}</div>;
}

export type Data = { head: string[]; rows: (string | number)[][] };
/** The picture: its data as a table, as a file, and as a question in Explore. */
export function Picture({ title, note, legend, data, format = String, question, go, actions, children }: { title: string; note?: ReactNode; legend?: ReactNode; data?: Data; format?: (value: number, column: number) => string; question?: Omit<View, 'id' | 'name'>; go?: Go; actions?: ReactNode; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  const { ask, range } = useStats(); const notify = useNotify();
  const download = () => data && void saveFile(`${slug(title)}-${range.from}-${range.to}.csv`, csvOf([data.head, ...data.rows])).catch(() => notify({ kind: 'info', title: 'Not downloaded' }));
  return (
    <section className="st-picture" aria-label={title}>
      <header><h2>{title}</h2><div className="st-row">{actions}
        {question && go && <IconButton kind="ghost" size="md" align="bottom-end" label="Continue in Explore" onClick={() => { ask({ ...question, id: '', name: '' }); go('explore'); }}><Explore /></IconButton>}
        {data && <IconButton kind="ghost" size="md" align="bottom-end" label="Download as CSV" onClick={download}><Csv /></IconButton>}
        {data && <IconButton kind="ghost" size="md" align="bottom-end" label={asTable ? 'Show as picture' : 'Show as table'} onClick={() => setAsTable(!asTable)}>{asTable ? <ChartColumn /> : <DataTable />}</IconButton>}
      </div></header>
      {!asTable && legend}
      <div className="st-picture__body">{asTable && data ? <table className="st-plain"><thead><tr>{data.head.map((name) => <th key={name}>{name}</th>)}</tr></thead><tbody>{data.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{typeof cell === 'number' ? (Number.isNaN(cell) ? '–' : format(cell, column)) : cell}</td>)}</tr>)}</tbody></table> : children}</div>
      {note && <p className="st-quiet">{note}</p>}
    </section>
  );
}

export function Board({ figures, chosen, onChoose, top, picture, panel }: { figures?: FigureItem[]; chosen?: string; onChoose?: (id: string) => void; top?: ReactNode; picture: ReactNode; panel: ReactNode }) {
  return <div className="st-board">{figures ? <Figures items={figures} chosen={chosen ?? ''} onChoose={(id) => onChoose?.(id)} /> : top}<div className="st-board__main">{picture}{panel}</div></div>;
}

export type Rank = { id: string; name: string; sub?: string; value: number; text: string; change?: ReactNode; share?: number; mark?: ReactNode };
/** Machines, materials, weekdays, trainings: always the same rows. */
export function Ranking({ rows, selected, onSelect }: { rows: Rank[]; selected?: string; onSelect?: (id: string) => void }) {
  const top = Math.max(1e-9, ...rows.map((row) => row.value));
  if (!rows.length) return <p className="st-quiet">Nothing in this period.</p>;
  return (
    <ul className="st-rank">{rows.map((row) => <li key={row.id}><button type="button" aria-pressed={row.id === selected} onClick={() => onSelect?.(row.id)}>
      <span className="st-lines"><strong>{row.name}</strong>{row.sub && <small>{row.sub}</small>}</span>
      <i><b style={{ inlineSize: `${Math.max(0, row.share ?? (row.value / top) * 100)}%` }} /></i>
      <span className="st-rank__value">{row.mark}{row.text}</span><span className="st-rank__change">{row.change}</span>
    </button></li>)}</ul>
  );
}
export const useFigure = (first: string, given?: string) => useState(given ?? first);

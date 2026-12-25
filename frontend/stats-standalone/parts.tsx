/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: small shared parts and helpers of the pages */
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Dropdown, Modal, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag, TextInput } from '@carbon/react';
import { ArrowDown, ArrowUp } from '@carbon/icons-react';
import { BatchFilter } from '../src/app/BatchFilter';
import { formatDate } from '../src/app/dateTime';
import { addDays, dayMonthLabel } from '../src/features/machinelogbook/statistics/period';
import { FIRST_DAY, GROUPS, MACHINES, MATERIALS, TODAY, type Job } from './data';
import { change, COMPARES, DIMENSIONS, dimension, euro, hoursText, PERIODS, type Measure } from './compute';
import { useStats } from './store';

export function Change({ by, now, then, suffix = true }: { by: Measure; now: number; then: number | null; suffix?: boolean }) {
  const { compare } = useStats();
  const result = change(by, now, then);
  if (!result) return <span className="st-change">No comparison</span>;
  const Icon = result.difference > 0 ? ArrowUp : ArrowDown;
  return <span className={`st-change st-change--${result.tone}`}>{result.tone !== 'flat' && <Icon size={16} aria-hidden="true" />}{result.text}{suffix && <span> {compare === 'year' ? 'vs. a year earlier' : 'vs. before'}</span>}</span>;
}
export const compareName = (compare: string) => (compare === 'year' ? 'A year earlier' : 'The period before');

export function Pick<T extends { id: string; label: string }>({ id, label, items, value, onChange, className, up }: { id: string; label: string; items: T[]; value: string; onChange: (id: string) => void; className?: string; up?: boolean }) {
  return <Dropdown id={id} className={className} titleText={label} label={label} size="md" direction={up ? 'top' : 'bottom'} items={items} itemToString={(item) => item?.label ?? ''} selectedItem={items.find((item) => item.id === value) ?? items[0]} onChange={({ selectedItem }) => selectedItem && onChange(selectedItem.id)} />;
}

/** Period, comparison and filters: one row for the whole page. */
export function Controls({ children }: { children?: ReactNode }) {
  const { period, range, compare, filter, then, shift, set } = useStats();
  const options = {
    process: [...new Set(MACHINES.map((item) => item.process))].map((name) => ({ id: name, label: name })),
    machine: MACHINES.map((item) => ({ id: item.id, label: item.name })),
    material: MATERIALS.map((item) => ({ id: item.id, label: item.name })),
    group: GROUPS.map((name) => ({ id: name, label: name })),
  };
  const chosen = Object.entries(filter).flatMap(([key, ids]) => ids.map((id) => ({ key, id })));
  return (
    <div className="st-bar">
      <div className="st-controls">
        <Pick id="st-period" label="Period" value={period} items={[...PERIODS.map(({ id, label }) => ({ id, label })), { id: 'custom', label: 'Own dates…' }]} onChange={(id) => set({ period: id, range: PERIODS.find((item) => item.id === id)?.range ?? range })} />
        {period === 'custom' && <>
          <TextInput id="st-from" type="date" labelText="From" size="md" min={FIRST_DAY} max={range.to} value={range.from} onChange={(event) => event.target.value >= FIRST_DAY && event.target.value <= range.to && set({ range: { ...range, from: event.target.value } })} />
          <TextInput id="st-to" type="date" labelText="To" size="md" min={range.from} max={addDays(TODAY, -1)} value={range.to} onChange={(event) => event.target.value >= range.from && event.target.value < TODAY && set({ range: { ...range, to: event.target.value } })} />
        </>}
        <Pick id="st-compare" label="Compare with" value={compare} items={COMPARES} onChange={(id) => set({ compare: id as typeof compare })} />
        <BatchFilter id="statistics" label="Statistics" categories={(['process', 'machine', 'material', 'group'] as const).map((key) => ({ key, label: dimension(key).label, options: options[key] }))} applied={filter} onApply={(next) => set({ filter: next })} onReset={() => set({ filter: {} })} />
        {children}
      </div>
      <div className="st-context">
        <span>{formatDate(range.from)} – {formatDate(range.to)}{then ? `, compared with ${formatDate(addDays(range.from, -shift))} – ${formatDate(addDays(range.to, -shift))}` : compare !== 'none' ? '. There is no data that old to compare with.' : ''}</span>
        {chosen.map(({ key, id }) => <Tag key={key + id} type="high-contrast" size="md" filter title="Remove filter" onClose={() => set({ filter: { ...filter, [key]: filter[key].filter((item) => item !== id) } })}>{dimension(key).name(id)}</Tag>)}
      </div>
    </div>
  );
}

export type Column<T> = { header: string; cell: (row: T) => ReactNode; value: (row: T) => number | string; end?: boolean; className?: string };
export function DataList<T extends { id: string }>({ label, rows, columns, selected, onSelect, sort: first = 1 }: { label: string; rows: T[]; columns: Column<T>[]; selected?: string; onSelect?: (id: string) => void; sort?: number }) {
  const [sort, setSort] = useState({ at: first, down: true });
  const value = columns[sort.at].value;
  const sorted = [...rows].sort((a, b) => { const x = value(a); const y = value(b); const order = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number); return sort.down ? -order : order; });
  return (
    <TableContainer className="st-list"><Table aria-label={label} size="lg" className="st-table">
      <TableHead><TableRow>{columns.map((column, index) => <TableHeader key={column.header} className={`${column.end ? 'st-end' : ''} ${column.className ?? ''}`} isSortable isSortHeader={sort.at === index} sortDirection={sort.at === index ? (sort.down ? 'DESC' : 'ASC') : 'NONE'} onClick={() => setSort({ at: index, down: sort.at === index ? !sort.down : index > 0 })}>{column.header}</TableHeader>)}</TableRow></TableHead>
      <TableBody>{sorted.map((row) => <TableRow key={row.id} isSelected={row.id === selected} aria-selected={row.id === selected} className={onSelect ? 'st-pick' : ''} onClick={() => onSelect?.(row.id)}>{columns.map((column, index) => <TableCell key={column.header} className={`${column.end ? 'st-end' : ''} ${column.className ?? ''}`}>{index === 0 && onSelect ? <button type="button" onClick={(event) => { event.stopPropagation(); onSelect(row.id); }}>{column.cell(row)}</button> : column.cell(row)}</TableCell>)}</TableRow>)}</TableBody>
    </Table></TableContainer>
  );
}

export const Panel = ({ title, meta, children }: { title: string; meta?: ReactNode; children: ReactNode }) => <aside className="st-panel" aria-label={title}><header><h2>{title}</h2>{meta && <p>{meta}</p>}</header>{children}</aside>;
export const Part = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => <section className="st-part"><div><h3>{title}</h3>{action}</div>{children}</section>;

/** The jobs behind a number. */
export function JobsDialog() {
  const { jobs, closeJobs } = useStats();
  const [page, setPage] = useState(1);
  const rows = jobs ? [...jobs.rows].reverse() : [];
  return createPortal(
    <Modal open={jobs !== null} passiveModal size="lg" modalHeading={jobs?.title ?? ''} modalLabel={`${rows.length} ${rows.length === 1 ? 'job' : 'jobs'}`} onRequestClose={() => { setPage(1); closeJobs(); }} hasScrollingContent>
      <table className="st-plain st-jobs"><thead><tr><th>Job</th><th>Started</th><th>Machine</th><th>Material</th><th>Outcome</th><th>Ran for</th><th>Charged</th></tr></thead>
        <tbody>{rows.slice(0, page * 25).map((job: Job) => <tr key={job.no}><td>J-{job.day.slice(0, 4)}-{String(job.no).padStart(6, '0')}</td><td>{dayMonthLabel(job.day)}, {Math.floor(job.start)}:{String(Math.round((job.start % 1) * 60) % 60).padStart(2, '0')}</td><td>{dimension('machine').name(job.machine)}</td><td>{dimension('material').name(job.material)}</td><td>{job.outcome}{job.reason && <small>{job.reason}</small>}</td><td>{hoursText(job.hours)}</td><td>{euro(job.charged)}</td></tr>)}</tbody></table>
      {rows.length > page * 25 && <button type="button" className="st-link" onClick={() => setPage(page + 1)}>Show 25 more</button>}
    </Modal>, document.body);
}

/** A click on a bar narrows the whole page to it, a second click takes that back. */
export function useNarrow() {
  const { filter, set } = useStats();
  return (key: string, id: string) => {
    if (!DIMENSIONS.find((item) => item.id === key)?.filter || !id) return;
    const on = filter[key]?.includes(id);
    set({ filter: { ...filter, [key]: on ? filter[key].filter((item) => item !== id) : [id] } });
  };
}

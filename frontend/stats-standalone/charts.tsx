// PROTOTYPE: small charts in the look of Carbon Charts, with what the page needs on top: a comparison mark per column, closed
// weeks, events, and columns that can be chosen by pointer and by arrow keys.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { IconButton } from '@carbon/react';
import { ChartColumn, DataTable } from '@carbon/icons-react';
import { StackCard } from '../src/app/components/CardList';

export type Series = { name: string; values: number[] };
export const colorOf = (index: number, name: string) => (name === 'Other' ? 'var(--st-other)' : `var(--st-${(index % 4) + 1})`);

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
const niceStep = (top: number) => {
  const rough = top / 4 || 1; const power = 10 ** Math.floor(Math.log10(rough));
  return power * ([1, 2, 2.5, 5, 10].find((step) => step * power >= rough && (step !== 2.5 || power >= 10)) ?? 10);
};

export type ColumnsProps = {
  label: string; labels: string[]; titles?: string[]; series: Series[]; format: (value: number) => string;
  /** Rates of several parts cannot be stacked and become lines. */
  lines?: boolean; compare?: number[]; compareName?: string;
  closed?: (string | undefined)[]; events?: string[][]; selected?: number | null; onSelect?: (index: number | null) => void; height?: number;
};
export function Columns({ label, labels, titles = labels, series, format, lines, compare, compareName, closed = [], events = [], selected = null, onSelect, height = 280 }: ColumnsProps) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const totals = labels.map((_, index) => series.reduce((total, item) => total + Math.max(0, item.values[index] ?? 0), 0));
  const top = Math.max(1e-9, ...(lines ? series.flatMap((item) => item.values.filter((value) => !Number.isNaN(value))) : totals), ...(compare ?? []));
  const low = Math.min(0, ...(series.length === 1 ? series[0].values : []));
  const step = niceStep(top - low);
  const max = Math.ceil(top / step) * step; const min = Math.floor(low / step) * step;
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, index) => min + index * step);
  const axis = (value: number) => format(value).replace(/\.00$/, '');
  const left = Math.max(...ticks.map((tick) => axis(tick).length)) * 7 + 12;
  const plot = { top: 24, bottom: height - 28, left, right: width - 4 };
  const slot = (plot.right - plot.left) / labels.length;
  const bar = Math.min(24, Math.max(3, slot * 0.6));
  const x = (index: number) => plot.left + slot * (index + 0.5);
  const y = (value: number) => plot.bottom - ((value - min) / (max - min || 1)) * (plot.bottom - plot.top);
  const every = Math.ceil(Math.max(...labels.map((item) => item.length)) * 7 / slot);
  const active = hover ?? null;
  const runs: { from: number; to: number; name: string }[] = [];
  closed.forEach((name, index) => { const last = runs[runs.length - 1]; if (!name) return; if (last?.name === name && last.to === index - 1) last.to = index; else runs.push({ from: index, to: index, name }); });
  const keys = (event: KeyboardEvent) => {
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (move) { event.preventDefault(); const next = Math.min(labels.length - 1, Math.max(0, (hover ?? selected ?? (move > 0 ? -1 : labels.length)) + move)); setHover(next); }
    if ((event.key === 'Enter' || event.key === ' ') && hover !== null) { event.preventDefault(); onSelect?.(hover === selected ? null : hover); }
    if (event.key === 'Escape') { setHover(null); onSelect?.(null); }
  };
  const shape = (index: number, value: number, base: number, last: boolean) => {
    const from = y(base); const to = y(base + value); const gap = base > 0 ? 2 : 0;
    const high = Math.min(from, to); const tall = Math.max(0, Math.abs(from - to) - gap);
    const round = last && value > 0 ? Math.min(3, tall, bar / 2) : 0; const start = x(index) - bar / 2;
    return `M${start} ${high + tall}V${high + round}q0 ${-round} ${round} ${-round}H${start + bar - round}q${round} 0 ${round} ${round}V${high + tall}Z`;
  };
  return (
    <div className="st-chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label={label} tabIndex={0} onKeyDown={keys} onBlur={() => setHover(null)} onPointerLeave={() => setHover(null)}>
        {runs.map((run) => (
          <g key={run.from} className="st-closed">
            <rect x={x(run.from) - slot / 2} width={slot * (run.to - run.from + 1)} y={plot.top} height={plot.bottom - plot.top} />
            {slot * (run.to - run.from + 1) > run.name.length * 6.5 && <text x={(x(run.from) + x(run.to)) / 2} y={plot.top + 16} textAnchor="middle">{run.name}</text>}
          </g>
        ))}
        {ticks.map((tick) => <g key={tick} className={tick === 0 ? 'st-grid st-grid--zero' : 'st-grid'}><line x1={plot.left} x2={plot.right} y1={y(tick)} y2={y(tick)} /><text x={plot.left - 8} y={y(tick) + 4} textAnchor="end">{axis(tick)}</text></g>)}
        {labels.map((text, index) => index % every === 0 && <text key={text + index} className="st-x" x={x(index)} y={height - 8} textAnchor={x(index) + text.length * 3.6 > width ? 'end' : 'middle'}>{text}</text>)}
        {active !== null && <rect className="st-band" x={x(active) - slot / 2} width={slot} y={plot.top} height={plot.bottom - plot.top} />}
        {lines
          ? series.map((item, at) => <g key={item.name}><path className="st-line" style={{ stroke: colorOf(at, item.name) }} d={item.values.map((value, index) => (Number.isNaN(value) ? '' : `${index && !Number.isNaN(item.values[index - 1]) ? 'L' : 'M'}${x(index)} ${y(value)}h0`)).join('')} />{item.values.map((value, index) => !Number.isNaN(value) && !(item.values[index - 1] >= 0) && !(item.values[index + 1] >= 0) ? <circle key={index} r="3" cx={x(index)} cy={y(value)} style={{ fill: colorOf(at, item.name) }} /> : null)}{active !== null && !Number.isNaN(item.values[active]) && <circle r="4" cx={x(active)} cy={y(item.values[active])} style={{ fill: colorOf(at, item.name) }} />}</g>)
          : labels.map((_, index) => {
              let base = 0;
              return <g key={index} opacity={selected !== null && selected !== index ? 0.35 : 1}>{series.map((item, at) => {
                const value = item.values[index] ?? 0; const from = base; base += Math.max(0, value);
                return value ? <path key={item.name} style={{ fill: colorOf(at, item.name) }} d={shape(index, value, from, series.slice(at + 1).every((rest) => !rest.values[index]))} /> : null;
              })}</g>;
            })}
        {compare?.map((value, index) => value ? <line key={index} className="st-before" x1={x(index) - bar / 2 - 3} x2={x(index) + bar / 2 + 3} y1={y(value)} y2={y(value)} /> : null)}
        {events.map((names, index) => names.length ? <path key={index} className="st-event" d={`M${x(index) - 5} 8h10l-5 8z`} /> : null)}
        {labels.map((text, index) => <rect key={text + index} className={onSelect ? 'st-hit st-hit--pick' : 'st-hit'} x={x(index) - slot / 2} width={slot} y={0} height={height} onPointerMove={() => setHover(index)} onClick={() => onSelect?.(selected === index ? null : index)} />)}
      </svg>
      {active !== null && (
        <div className="st-tip" role="status" style={{ insetInlineStart: Math.min(width - 210, Math.max(0, x(active) + (x(active) > width / 2 ? -218 : 14))) }}>
          <p>{titles[active]}</p>
          {series.map((item, at) => (series.length === 1 || lines || item.values[active] !== 0) && !Number.isNaN(item.values[active]) && <div key={item.name}><i style={{ background: colorOf(at, item.name) }} /><strong>{format(item.values[active] ?? 0)}</strong><span>{item.name}</span></div>)}
          {compare && <div><i className="st-tip__before" /><strong>{format(compare[active])}</strong><span>{compareName}</span></div>}
          {closed[active] && <p>{closed[active]}</p>}
          {events[active]?.map((name) => <p key={name}>Event: {name}</p>)}
        </div>
      )}
    </div>
  );
}

export function Legend({ items, before, events }: { items: string[]; before?: string; events?: boolean }) {
  return (
    <ul className="st-legend">
      {items.map((name, index) => <li key={name}><i style={{ background: colorOf(index, name) }} />{name}</li>)}
      {before && <li><i className="st-legend__before" />{before}</li>}
      {events && <li><svg width="10" height="8" aria-hidden="true"><path className="st-event" d="M0 0h10l-5 8z" /></svg>Event</li>}
    </ul>
  );
}

export function Spark({ values }: { values: number[] }) {
  const top = Math.max(1e-9, ...values); const low = Math.min(0, ...values);
  const at = (value: number, index: number) => `${(index / Math.max(1, values.length - 1)) * 100} ${23 - ((value - low) / (top - low)) * 22}`;
  return <svg className="st-spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path d={`M${values.map(at).join('L')}`} /></svg>;
}

export type Bar = { key: string; name: string; value: number; text: string; note?: string; before?: number; on?: boolean };
/** Bars on one line each; a row is a button where it leads somewhere. */
export function Bars({ rows, onPick, hint, limit = 6 }: { rows: Bar[]; onPick?: (row: Bar) => void; hint?: (row: Bar) => string; limit?: number }) {
  const [all, setAll] = useState(false);
  const top = Math.max(1e-9, ...rows.map((row) => Math.max(row.value, row.before ?? 0)));
  if (!rows.length) return <p className="st-quiet">Nothing in this period.</p>;
  const line = (row: Bar) => (
    <>
      <span className="st-bars__name">{row.name}</span><span className="st-bars__value">{row.text}</span>
      <span className="st-bars__track"><i style={{ inlineSize: `${Math.max(0, row.value / top) * 100}%` }} />{row.before !== undefined && <b style={{ insetInlineStart: `${(row.before / top) * 100}%` }} />}</span>
      {row.note && <small>{row.note}</small>}
    </>
  );
  return (
    <>
      <ul className="st-bars">{(all ? rows : rows.slice(0, limit)).map((row) => <li key={row.key}>{onPick ? <button type="button" className={row.on ? 'is-on' : ''} aria-pressed={row.on} title={hint?.(row)} onClick={() => onPick(row)}>{line(row)}</button> : <div>{line(row)}</div>}</li>)}</ul>
      {rows.length > limit && <button type="button" className="st-link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </>
  );
}

export type Cell = { key: string; row: number; column: number; value: number; text: string; title: string };
export function Heat({ rows, columns, cells, selected, onSelect, label, wide }: { rows: string[]; columns: string[]; cells: Cell[]; selected?: string; onSelect?: (key: string) => void; label: string; wide?: boolean }) {
  const top = Math.max(1e-9, ...cells.map((cell) => cell.value));
  return (
    <div className={wide ? 'st-heat st-heat--wide' : 'st-heat'} role="group" aria-label={label} style={{ gridTemplateColumns: `auto repeat(${columns.length}, minmax(0, 1fr))` }}>
      <span />{columns.map((name) => <span key={name} className="st-heat__column">{name.split(':')[0]}<span>{name.includes(':') && ':00'}</span></span>)}
      {rows.map((name, row) => [<span key={name} className="st-heat__row">{name}</span>, ...columns.map((_, column) => {
        const cell = cells.find((item) => item.row === row && item.column === column);
        if (!cell) return <span key={`${row}-${column}`} className="st-heat__none" />;
        const share = cell.value / top;
        return <button type="button" key={cell.key} aria-label={cell.title} title={cell.title} aria-pressed={selected === cell.key} className={share > 0.8 ? 'is-strong' : ''} style={{ '--share': `${Math.round(8 + share * 92)}%` } as React.CSSProperties} onClick={() => onSelect?.(cell.key)}>{cell.text}</button>;
      })])}
    </div>
  );
}

/** A card whose picture can be read as a table too. */
export function Figure({ title, action, legend, table, children, className }: { title: string; action?: ReactNode; legend?: ReactNode; table?: { head: string[]; rows: string[][] }; children: ReactNode; className?: string }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <StackCard title={title} className={className} action={<span className="st-row">{action}{table && <IconButton kind="ghost" size="sm" align="left" label={asTable ? 'Show as chart' : 'Show as table'} onClick={() => setAsTable(!asTable)}>{asTable ? <ChartColumn /> : <DataTable />}</IconButton>}</span>}>
      {legend}
      {asTable && table ? <div className="st-scroll"><table className="st-plain"><thead><tr>{table.head.map((name) => <th key={name}>{name}</th>)}</tr></thead><tbody>{table.rows.map((row) => <tr key={row[0]}>{row.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table></div> : children}
    </StackCard>
  );
}

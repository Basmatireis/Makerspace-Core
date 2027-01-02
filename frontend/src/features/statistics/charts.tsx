/* eslint-disable react-refresh/only-export-components -- the charts and the colours of their series belong together */
// Small charts in the look of Carbon Charts, with what the page needs on top: a comparison mark per column, closed
// weeks, events, and columns that can be chosen by pointer and by arrow keys.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { useMode, useSay } from './report/mode';

export type Series = { name: string; values: number[] };
export const colorOf = (index: number, name: string) =>
  ['Other', 'Andere', 'On other days'].includes(name) ? 'var(--st-other)' : `var(--st-${(index % 4) + 1})`;

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 640, height: 300 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({
        width: Math.max(240, entry.contentRect.width),
        height: Math.max(180, Math.floor(entry.contentRect.height)),
      }),
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}
const niceStep = (top: number) => {
  const rough = top / 3 || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  return power * ([1, 2, 2.5, 5, 10].find((step) => step * power >= rough && (step !== 2.5 || power >= 10)) ?? 10);
};

export type ColumnsProps = {
  label: string;
  labels: string[];
  titles?: string[];
  series: Series[];
  format: (value: number) => string;
  /** Rates of several parts cannot be stacked and become lines. */
  lines?: boolean;
  compare?: number[];
  compareName?: string;
  closed?: (string | undefined)[];
  events?: string[][];
  selected?: number | null;
  onSelect?: (index: number | null) => void;
  height?: number;
};
export function Columns({
  label,
  labels,
  titles = labels,
  series,
  format,
  lines,
  compare,
  compareName,
  closed = [],
  events = [],
  selected: picked = null,
  onSelect,
  height: fixed,
}: ColumnsProps) {
  // On a page of the report nothing is chosen.
  const say = useSay();
  const selected = useMode() ? null : picked;
  const [ref, { width, height: room }] = useSize();
  // Without a height of its own the chart takes the room its card has left.
  const height = fixed ?? room;
  const [hover, setHover] = useState<number | null>(null);
  const totals = labels.map((_, index) =>
    series.reduce((total, item) => total + Math.max(0, item.values[index] ?? 0), 0),
  );
  const top = Math.max(
    1e-9,
    ...(lines ? series.flatMap((item) => item.values.filter((value) => !Number.isNaN(value))) : totals),
    ...(compare ?? []),
  );
  const low = Math.min(0, ...(series.length === 1 ? series[0].values : []));
  const rough = niceStep(top - low);
  // Whole numbers need no lines in between.
  const step = rough < 1 && format(rough) === format(rough * 2) ? 1 : rough;
  const max = Math.ceil(top / step) * step;
  const min = Math.floor(low / step) * step;
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, index) => min + index * step);
  const axis = (value: number) => say(format(value).replace(/\.00$/, ''));
  const left = Math.max(...ticks.map((tick) => axis(tick).length)) * 7 + 12;
  const plot = { top: 24, bottom: height - 28, left, right: width - 4 };
  const slot = (plot.right - plot.left) / labels.length;
  const bar = Math.min(20, Math.max(3, slot * 0.5));
  const x = (index: number) => plot.left + slot * (index + 0.5);
  const y = (value: number) => plot.bottom - ((value - min) / (max - min || 1)) * (plot.bottom - plot.top);
  const every = Math.ceil((Math.max(...labels.map((item) => item.length)) * 7 + 12) / slot);
  const active = hover ?? null;
  const runs: { from: number; to: number; name: string }[] = [];
  closed.forEach((name, index) => {
    const last = runs[runs.length - 1];
    if (!name) return;
    if (last?.name === name && last.to === index - 1) last.to = index;
    else runs.push({ from: index, to: index, name });
  });
  const keys = (event: KeyboardEvent) => {
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (move) {
      event.preventDefault();
      const next = Math.min(
        labels.length - 1,
        Math.max(0, (hover ?? selected ?? (move > 0 ? -1 : labels.length)) + move),
      );
      setHover(next);
    }
    if ((event.key === 'Enter' || event.key === ' ') && hover !== null) {
      event.preventDefault();
      onSelect?.(hover === selected ? null : hover);
    }
    if (event.key === 'Escape') {
      setHover(null);
      onSelect?.(null);
    }
  };
  const shape = (index: number, value: number, base: number, last: boolean) => {
    const from = y(base);
    const to = y(base + value);
    const gap = base > 0 ? 2 : 0;
    const high = Math.min(from, to);
    const tall = Math.max(0, Math.abs(from - to) - gap);
    const round = last && value > 0 ? Math.min(3, tall, bar / 2) : 0;
    const start = x(index) - bar / 2;
    return `M${start} ${high + tall}V${high + round}q0 ${-round} ${round} ${-round}H${start + bar - round}q${round} 0 ${round} ${round}V${high + tall}Z`;
  };
  return (
    <div className={fixed ? 'st-chart' : 'st-chart st-chart--fill'} ref={ref}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={label}
        tabIndex={0}
        onKeyDown={keys}
        onBlur={() => setHover(null)}
        onPointerLeave={() => setHover(null)}
      >
        {runs.map((run) => (
          <g key={run.from} className="st-closed">
            <rect
              x={x(run.from) - slot / 2}
              width={slot * (run.to - run.from + 1)}
              y={plot.top}
              height={plot.bottom - plot.top}
            />
            {slot * (run.to - run.from + 1) > run.name.length * 6.5 && (
              <text x={(x(run.from) + x(run.to)) / 2} y={plot.top + 16} textAnchor="middle">
                {say(run.name)}
              </text>
            )}
          </g>
        ))}
        {ticks.map((tick) => (
          <g key={tick} className={tick === 0 ? 'st-grid st-grid--zero' : 'st-grid'}>
            <line x1={plot.left} x2={plot.right} y1={y(tick)} y2={y(tick)} />
            <text x={plot.left - 8} y={y(tick) + 4} textAnchor="end">
              {axis(tick)}
            </text>
          </g>
        ))}
        {labels.map(
          (text, index) =>
            index % every === 0 && (
              <text
                key={text + index}
                className="st-x"
                x={x(index)}
                y={height - 8}
                textAnchor={x(index) + text.length * 3.6 > width ? 'end' : 'middle'}
              >
                {say(text)}
              </text>
            ),
        )}
        {active !== null && (
          <rect
            className="st-band"
            x={x(active) - slot / 2}
            width={slot}
            y={plot.top}
            height={plot.bottom - plot.top}
          />
        )}
        {lines
          ? series.map((item, at) => (
              <g key={item.name}>
                <path
                  className="st-line"
                  style={{ stroke: colorOf(at, item.name) }}
                  d={item.values
                    .map((value, index) =>
                      Number.isNaN(value)
                        ? ''
                        : `${index && !Number.isNaN(item.values[index - 1]) ? 'L' : 'M'}${x(index)} ${y(value)}h0`,
                    )
                    .join('')}
                />
                {item.values.map((value, index) =>
                  !Number.isNaN(value) && !(item.values[index - 1] >= 0) && !(item.values[index + 1] >= 0) ? (
                    <circle key={index} r="3" cx={x(index)} cy={y(value)} style={{ fill: colorOf(at, item.name) }} />
                  ) : null,
                )}
                {active !== null && !Number.isNaN(item.values[active]) && (
                  <circle r="4" cx={x(active)} cy={y(item.values[active])} style={{ fill: colorOf(at, item.name) }} />
                )}
              </g>
            ))
          : labels.map((_, index) => {
              let base = 0;
              return (
                <g key={index} opacity={selected !== null && selected !== index ? 0.35 : 1}>
                  {series.map((item, at) => {
                    const value = item.values[index] ?? 0;
                    const from = base;
                    base += Math.max(0, value);
                    return value ? (
                      <path
                        key={item.name}
                        style={{ fill: series.length === 1 ? 'var(--st-solo)' : colorOf(at, item.name) }}
                        d={shape(
                          index,
                          value,
                          from,
                          series.slice(at + 1).every((rest) => !rest.values[index]),
                        )}
                      />
                    ) : null;
                  })}
                </g>
              );
            })}
        {compare && (
          <path
            className="st-before"
            d={compare
              .map((value, index) =>
                closed[index] ? '' : `${index && !closed[index - 1] ? 'L' : 'M'}${x(index)} ${y(value)}h0`,
              )
              .join('')}
          />
        )}
        {events.map((names, index) =>
          names.length ? <path key={index} className="st-event" d={`M${x(index) - 5} 8h10l-5 8z`} /> : null,
        )}
        {labels.map((text, index) => (
          <rect
            key={text + index}
            className={onSelect ? 'st-hit st-hit--pick' : 'st-hit'}
            x={x(index) - slot / 2}
            width={slot}
            y={0}
            height={height}
            onPointerMove={() => setHover(index)}
            onClick={() => onSelect?.(selected === index ? null : index)}
          />
        ))}
      </svg>
      {active !== null && (
        <div
          className="st-tip"
          role="status"
          style={{
            insetInlineStart: Math.min(width - 210, Math.max(0, x(active) + (x(active) > width / 2 ? -218 : 14))),
          }}
        >
          <p>{titles[active]}</p>
          {series.map(
            (item, at) =>
              (series.length === 1 || lines || item.values[active] !== 0) &&
              !Number.isNaN(item.values[active]) && (
                <div key={item.name}>
                  <i style={{ background: series.length === 1 ? 'var(--st-solo)' : colorOf(at, item.name) }} />
                  <strong>{format(item.values[active] ?? 0)}</strong>
                  <span>{item.name}</span>
                </div>
              ),
          )}
          {compare && (
            <div>
              <i className="st-tip__before" />
              <strong>{format(compare[active])}</strong>
              <span>{compareName}</span>
            </div>
          )}
          {closed[active] && <p>{closed[active]}</p>}
          {events[active]?.map((name) => (
            <p key={name}>Event: {name}</p>
          ))}
        </div>
      )}
    </div>
  );
}

export function Legend({ items, before, events }: { items: string[]; before?: string; events?: boolean }) {
  const say = useSay();
  return (
    <ul className="st-legend">
      {items.map((name, index) => (
        <li key={name}>
          <i style={{ background: items.length === 1 ? 'var(--st-solo)' : colorOf(index, name) }} />
          {say(name)}
        </li>
      ))}
      {before && (
        <li>
          <i className="st-legend__before" />
          {say(before)}
        </li>
      )}
      {events && (
        <li>
          <svg width="10" height="8" aria-hidden="true">
            <path className="st-event" d="M0 0h10l-5 8z" />
          </svg>
          {say('Event')}
        </li>
      )}
    </ul>
  );
}

export type Bar = { key: string; name: string; value: number; text: string; note?: string; on?: boolean };
/** Bars on one line each; a row is a button where it leads somewhere. */
export function Bars({
  rows,
  onPick,
  hint,
  limit = 6,
}: {
  rows: Bar[];
  onPick?: (row: Bar) => void;
  hint?: (row: Bar) => string;
  limit?: number;
}) {
  const [all, setAll] = useState(false);
  const top = Math.max(1e-9, ...rows.map((row) => row.value));
  if (!rows.length) return <p className="st-quiet">Nothing in this period.</p>;
  const line = (row: Bar) => (
    <>
      <span className="st-bars__name">{row.name}</span>
      <span className="st-bars__value">{row.text}</span>
      <span className="st-bars__track">
        <i style={{ inlineSize: `${Math.max(0, row.value / top) * 100}%` }} />
      </span>
      {row.note && <small>{row.note}</small>}
    </>
  );
  return (
    <>
      <ul className="st-bars">
        {(all ? rows : rows.slice(0, limit)).map((row) => (
          <li key={row.key}>
            {onPick ? (
              <button
                type="button"
                className={row.on ? 'is-on' : ''}
                aria-pressed={row.on}
                title={hint?.(row)}
                onClick={() => onPick(row)}
              >
                {line(row)}
              </button>
            ) : (
              <div>{line(row)}</div>
            )}
          </li>
        ))}
      </ul>
      {rows.length > limit && (
        <button type="button" className="st-link" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </>
  );
}

export type Cell = {
  /** Underlined, for hours with an open day. */ mark?: boolean;
  key: string;
  row: number;
  column: number;
  value: number;
  text: string;
  title: string;
};
export function Heat({
  rows: all,
  notes,
  ranks,
  groups,
  columns,
  cells,
  selected,
  onSelect,
  label,
  tall,
}: {
  tall?: boolean;
  rows: string[];
  /** Under the name of each row. */ notes?: string[];
  /** How important each row is, 0 first: a long table starts with the first eight. */ ranks?: number[];
  /** Names over columns that belong together. */ groups?: [name: string, size: number][];
  columns: string[];
  cells: Cell[];
  selected?: string;
  onSelect?: (key: string) => void;
  label: string;
}) {
  const say = useSay();
  const mode = useMode();
  const [whole, setWhole] = useState(false);
  const top = Math.max(1e-9, ...cells.map((cell) => cell.value));
  const few = tall && !whole && all.length > 10;
  const rows = all.map((name, row) => ({ name, row })).filter(({ row }) => !few || (ranks?.[row] ?? row) < 8);
  const more = all.length - rows.length;
  return (
    <div
      className={`st-heat${tall ? ' st-heat--tall' : ''}${groups ? ' has-groups' : ''}`}
      role="group"
      aria-label={label}
      style={{ gridTemplateColumns: `auto repeat(${columns.length}, minmax(0, 1fr))` }}
    >
      {groups && (
        <>
          <span />
          {groups.map(([name, size]) => (
            <span key={name} className="st-heat__group" style={{ gridColumn: `span ${size}` }}>
              {say(name)}
            </span>
          ))}
        </>
      )}
      <span />
      {columns.map((name) => (
        <span key={name} className="st-heat__column">
          {say(name.split(':')[0])}
          <span>{name.includes(':') && ':00'}</span>
        </span>
      ))}
      {rows.map(({ name, row }) => [
        <span key={name} className="st-heat__row">
          {say(name)}
          {notes && <small>{say(notes[row])}</small>}
        </span>,
        ...columns.map((_, column) => {
          const cell = cells.find((item) => item.row === row && item.column === column);
          if (!cell) return <span key={`${row}-${column}`} className="st-heat__none" />;
          const share = cell.value / top;
          return (
            <button
              type="button"
              key={cell.key}
              aria-label={cell.title}
              title={cell.title}
              aria-pressed={selected === cell.key}
              className={`${share > 0.8 ? 'is-strong' : ''}${cell.mark ? ' is-marked' : ''}`}
              style={{ '--share': `${share ? Math.round(8 + share * 92) : tall ? 0 : 8}%` } as React.CSSProperties}
              onClick={() => onSelect?.(cell.key)}
            >
              {say(cell.text)}
            </button>
          );
        }),
      ])}
      {more > 0 &&
        (mode ? (
          <p className="st-heat__more">{say(`and ${more} more`)}</p>
        ) : (
          <button type="button" className="st-heat__more" onClick={() => setWhole(true)}>
            Show {more} more
          </button>
        ))}
    </div>
  );
}

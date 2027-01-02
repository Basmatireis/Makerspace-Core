/* eslint-disable react-refresh/only-export-components -- pictures and the scales they stand on */
// One picture per kind of question instead of the same bar everywhere. All of them stand in the same rows or blocks.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { addDays, dayMonthLabel, daysBetween, type DateRange } from './period';
import { ArrowLeft } from '@carbon/icons-react';
import { euro, sum, type Bucket } from './compute';
import type { Outage } from './data';
import { useMode, useSay } from './report/mode';

type Size = { width: number; height: number };
type Tip = { x: number; title: string; lines: { text: string; name: string; color?: string }[] };
/** A drawing in real pixels, so that dots stay round. `tip` answers for the place under the pointer. */
export function Draw({
  children,
  tip,
  label,
}: {
  children: (size: Size) => ReactNode;
  tip?: (x: number, size: Size) => Tip | undefined;
  label?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [over, setOver] = useState<Tip>();
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) }),
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const move = (event: PointerEvent) => {
    if (!tip || event.pointerType === 'touch') return;
    setOver(tip(event.clientX - ref.current!.getBoundingClientRect().left, size));
  };
  return (
    <span ref={ref} className="st-draw" onPointerMove={move} onPointerLeave={() => setOver(undefined)}>
      {size.width > 0 && (
        <svg
          width={size.width}
          height={size.height}
          role={label ? 'img' : undefined}
          aria-label={label}
          aria-hidden={label ? undefined : true}
        >
          {children(size)}
          {over && <line className="st-draw__at" x1={over.x} x2={over.x} y1={0} y2={size.height} />}
        </svg>
      )}
      {over && (
        <span
          className="st-tip"
          aria-hidden="true"
          style={
            over.x > size.width / 2 ? { insetInlineEnd: size.width - over.x + 12 } : { insetInlineStart: over.x + 12 }
          }
        >
          <span>{over.title}</span>
          {over.lines.map((line) => (
            <span key={line.name} className="st-tip__line">
              <i style={{ background: line.color ?? 'var(--st-solo)' }} />
              <strong>{line.text}</strong>
              <span>{line.name}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

export type Tick = { at: number; label: string };
export type Row = {
  id: string;
  name: string;
  sub?: string;
  text: string;
  change?: ReactNode;
  mark?: ReactNode;
  draw: ReactNode;
};
/** The same rows everywhere: who, a drawing on the scale of the head, the figure. */
export function Rows({
  rows: all,
  axis = [],
  selected,
  onSelect,
}: {
  rows: Row[];
  axis?: Tick[];
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const say = useSay();
  const mode = useMode();
  const [whole, setWhole] = useState(false);
  // A long list starts with its first eight; the rest is one click away, on paper a line says how many are missing.
  const rows = all.slice(
    0,
    mode ? mode.limit : whole || all.length <= 12 || all.findIndex((row) => row.id === selected) > 7 ? undefined : 8,
  );
  const more = all.length - rows.length;
  if (!rows.length) return <p className="st-quiet">{say('Nothing in this period.')}</p>;
  // Labels that would touch are left out, their lines stay.
  const named = axis.reduce<Tick[]>(
    (kept, tick) =>
      kept.length && tick.at - kept[kept.length - 1].at < (tick.at > 0.94 ? 0.2 : 0.1) ? kept : [...kept, tick],
    [],
  );
  return (
    <div className="st-rows" style={{ '--rows': rows.length } as React.CSSProperties}>
      {axis.length > 0 && (
        <div className="st-rows__axis" aria-hidden="true">
          <span />
          <span>
            {named.map((tick) => (
              <span
                key={tick.at}
                className={tick.at > 0.94 ? 'is-end' : undefined}
                style={tick.at > 0.94 ? { insetInlineEnd: 0 } : { insetInlineStart: `${tick.at * 100}%` }}
              >
                {say(tick.label)}
              </span>
            ))}
          </span>
          <span />
        </div>
      )}
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <button type="button" aria-pressed={row.id === selected} onClick={() => onSelect(row.id)}>
              <span className="st-lines">
                <strong>{say(row.name)}</strong>
                {row.sub && <small>{say(row.sub)}</small>}
              </span>
              <span className="st-rows__draw">
                {axis.map((tick) => (
                  <i key={tick.at} style={{ insetInlineStart: `${tick.at * 100}%` }} />
                ))}
                {row.draw}
              </span>
              <span className="st-rows__value">
                <strong>
                  {row.mark}
                  {say(row.text)}
                </strong>
                {row.change}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {more > 0 &&
        (mode ? (
          <p className="st-rows__more">{say(`and ${more} more`)}</p>
        ) : (
          <button type="button" className="st-rows__more" onClick={() => setWhole(true)}>
            Show {more} more
          </button>
        ))}
    </div>
  );
}

// Scales
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Where a day lies in the period, from 0 to 1. */
export const placeOf = (range: DateRange, day: string, hour = 0) =>
  (daysBetween(range.from, day) - 1 + hour / 24) / daysBetween(range.from, range.to);
export function timeAxis(range: DateRange): Tick[] {
  const days = daysBetween(range.from, range.to);
  if (days <= 45) {
    const step = days <= 10 ? 1 : 7;
    return Array.from({ length: Math.ceil(days / step) }, (_, index) => addDays(range.from, index * step)).map(
      (day) => ({ at: placeOf(range, day), label: dayMonthLabel(day) }),
    );
  }
  const months: string[] = [];
  let [year, month] = range.from.split('-').map(Number);
  if (!range.from.endsWith('-01')) month += 1;
  for (;;) {
    if (month > 12) {
      month -= 12;
      year += 1;
    }
    const day = `${year}-${String(month).padStart(2, '0')}-01`;
    if (day > range.to) break;
    months.push(day);
    month += 1;
  }
  const every = Math.ceil(months.length / 7);
  return months
    .filter((_, index) => index % every === 0)
    .map((day) => ({
      at: placeOf(range, day),
      label: `${MONTHS[Number(day.slice(5, 7)) - 1]}${day.slice(5, 7) === '01' || months.length > 12 ? ` ${day.slice(2, 4)}` : ''}`,
    }));
}
/** A scale on which every step doubles or so: lengths and prices reach from minutes to days and from cents to hundreds. */
export function wideScale(values: number[], steps: number[], label: (value: number) => string) {
  const least = Math.min(...values);
  const most = Math.max(...values);
  const from = [...steps].reverse().find((step) => step <= least) ?? steps[0];
  const to = steps.find((step) => step >= most) ?? steps[steps.length - 1];
  const place = (value: number) => Math.min(1, Math.max(0, Math.log(value / from) / Math.log(to / from || 2)));
  return {
    place,
    axis: steps.filter((step) => step >= from && step <= to).map((step) => ({ at: place(step), label: label(step) })),
  };
}
export function evenScale(values: number[]) {
  const most = Math.max(1, ...values);
  const step = [1, 2, 5, 10, 20, 50, 100].find((item) => most / item <= 5) ?? 200;
  const top = Math.ceil(most / step) * step;
  return {
    place: (value: number) => value / top,
    axis: Array.from({ length: top / step + 1 }, (_, index) => ({
      at: (index * step) / top,
      label: String(index * step),
    })),
  };
}

/** Running over time: columns on the days they stand for, and what the comparison did as a line. */
export function Course({
  buckets,
  range,
  values,
  before,
  top,
  format,
  names,
}: {
  buckets: Bucket[];
  range: DateRange;
  values: number[];
  before?: number[] | null;
  top: number;
  format: (value: number) => string;
  names: [string, string];
}) {
  const edge = (index: number) => Math.max(0, placeOf(range, buckets[index].from));
  const end = (index: number) => Math.min(1, placeOf(range, buckets[index].to, 24));
  return (
    <Draw
      tip={(x, { width }) => {
        const index = buckets.findIndex((_, at) => x / width <= end(at));
        return index < 0
          ? undefined
          : {
              x: ((edge(index) + end(index)) / 2) * width,
              title: buckets[index].title,
              lines: [
                { text: format(values[index]), name: names[0] },
                ...(before ? [{ text: format(before[index]), name: names[1], color: 'var(--st-other)' }] : []),
              ],
            };
      }}
    >
      {({ width, height }) => {
        const y = (value: number) => height - 1 - (value / (top || 1)) * (height - 6);
        return (
          <>
            <line className="st-draw__base" x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} />
            {values.map((value, index) => {
              const a = edge(index) * width;
              const wide = Math.max(1.5, (end(index) - edge(index)) * width - 2);
              const high = height - 1 - y(value);
              const round = Math.min(2, wide / 2, high);
              return (
                value > 0 && (
                  <path
                    key={index}
                    className="st-draw__solid"
                    d={`M${a + 1} ${height - 1}v${-(high - round)}q0 ${-round} ${round} ${-round}h${wide - 2 * round}q${round} 0 ${round} ${round}v${high - round}z`}
                  />
                )
              );
            })}
            {before && (
              <path
                className="st-before"
                d={before
                  .map((value, index) => `${index ? 'L' : 'M'}${((edge(index) + end(index)) / 2) * width} ${y(value)}`)
                  .join('')}
              />
            )}
          </>
        );
      }}
    </Draw>
  );
}

/** Every day of the period as a cell: it ran, it stood still, it was out of order. */
export function Days({ range, ran, out }: { range: DateRange; ran: Set<string>; out: Outage[] }) {
  const days = Array.from({ length: daysBetween(range.from, range.to) }, (_, index) => addDays(range.from, index));
  const reason = (day: string) => out.find(({ from, to }) => day >= from && day <= to)?.why;
  return (
    <Draw
      tip={(x, { width }) => {
        const day = days[Math.min(days.length - 1, Math.max(0, Math.floor((x / width) * days.length)))];
        const why = reason(day);
        return {
          x: ((days.indexOf(day) + 0.5) / days.length) * width,
          title: `${dayMonthLabel(day)} ${day.slice(0, 4)}`,
          lines: [
            {
              text: why ?? (ran.has(day) ? 'Ran' : 'Did not run'),
              name: '',
              color: why ? 'var(--st-3)' : ran.has(day) ? 'var(--st-solo)' : 'var(--st-track)',
            },
          ],
        };
      }}
    >
      {({ width, height }) => {
        const wide = width / days.length;
        const gap = wide > 5 ? 1 : 0;
        const top = Math.max(2, height * 0.24);
        const high = height - 2 * top;
        const of = (wanted: (day: string) => boolean) =>
          days
            .map((day, index) =>
              wanted(day)
                ? `M${(index * wide).toFixed(2)} ${top}h${Math.max(0.5, wide - gap).toFixed(2)}v${high}h${-Math.max(0.5, wide - gap).toFixed(2)}z`
                : '',
            )
            .join('');
        return (
          <>
            <path className="st-draw__idle" d={of((day) => !ran.has(day) && !reason(day))} />
            <path className="st-draw__soft" d={of((day) => ran.has(day) && !reason(day))} />
            {out.map(({ from, to }) => {
              const a = Math.max(0, placeOf(range, from)) * width;
              const b = Math.min(1, placeOf(range, to, 24)) * width;
              return (
                <rect
                  key={from}
                  className="st-draw__bad"
                  x={a}
                  width={Math.max(4, b - a)}
                  y={top - 4}
                  height={high + 8}
                  rx={2}
                />
              );
            })}
          </>
        );
      }}
    </Draw>
  );
}

/** An open day and the night after it, hour by hour. */
export function OpenDayCourse({
  hours,
  top,
  from,
}: {
  hours: { open: number; around: number }[];
  top: number;
  from: number;
}) {
  const percent = (value: number) => `${Math.round(value * 100)} %`;
  return (
    <Draw
      tip={(x, { width }) => {
        const index = Math.min(23, Math.max(0, Math.floor((x / width) * 24)));
        const item = hours[index];
        const hour = (index + from) % 24;
        return {
          x: ((index + 0.5) / 24) * width,
          title: `${hour}:00 – ${(hour + 1) % 24}:00${index + from >= 24 ? ', the next morning' : ''}`,
          lines: [
            { text: percent(item.open), name: 'of the open days, while open', color: 'var(--st-1)' },
            { text: percent(item.around), name: 'of the open days, closed then', color: 'var(--st-2)' },
          ],
        };
      }}
    >
      {({ width, height }) => {
        const wide = width / 24;
        const y = (value: number) => (value / (top || 1)) * (height - 6);
        const gap = wide > 6 ? 2 : 1;
        return (
          <>
            <line className="st-draw__base" x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} />
            {hours.map((item, index) => {
              const open = y(item.open);
              const around = y(item.around);
              return (
                <g key={index}>
                  {open > 0 && (
                    <rect
                      style={{ fill: 'var(--st-1)' }}
                      x={index * wide + gap / 2}
                      width={wide - gap}
                      y={height - 1 - open}
                      height={open}
                    />
                  )}
                  {around > 0 && (
                    <rect
                      style={{ fill: 'var(--st-2)' }}
                      x={index * wide + gap / 2}
                      width={wide - gap}
                      y={height - 1 - open - around - (open > 0 ? 1 : 0)}
                      height={around}
                    />
                  )}
                </g>
              );
            })}
          </>
        );
      }}
    </Draw>
  );
}

const dots = (points: [number, number][]) => points.map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h0`).join('');
/** Every single value as a dot on one scale, with the average as a mark. Equal values stand on top of each other. */
export function Dots({
  values,
  place,
  average,
  big,
}: {
  values: number[];
  place: (value: number) => number;
  average: number;
  big?: boolean;
}) {
  return (
    <Draw>
      {({ width, height }) => {
        const size = big ? 9 : 5;
        const room = width - size;
        const columns = new Map<number, number>();
        const at = values.map((value) => {
          const column = Math.round((place(value) * room) / size);
          const level = columns.get(column) ?? 0;
          columns.set(column, level + 1);
          return [column, level];
        });
        const pitch = Math.min(
          size,
          (height - size - 4) / Math.max(1, ...[...columns.values()].map((count) => count - 1)),
        );
        const points = at.map(([column, level]): [number, number] => [
          column * size + size / 2,
          height / 2 + (level - (columns.get(column)! - 1) / 2) * pitch,
        ]);
        const mean = place(average) * room + size / 2;
        return (
          <>
            <path className="st-draw__dots" strokeWidth={size - 1} d={dots(points)} />
            <line className="st-draw__mean-edge" x1={mean} x2={mean} y1={1} y2={height - 1} />
            <line className="st-draw__mean" x1={mean} x2={mean} y1={1} y2={height - 1} />
          </>
        );
      }}
    </Draw>
  );
}

/** Every job on its day; the failed ones stand out. */
export function Marks({ fine, failed }: { fine: number[]; failed: number[] }) {
  return (
    <Draw>
      {({ width, height }) => {
        const middle = height / 2;
        const line = (at: number[], half: number) =>
          at.map((x) => `M${(x * (width - 6) + 3).toFixed(1)} ${middle - half}v${half * 2}`).join('');
        return (
          <>
            <path className="st-draw__fine" d={line(fine, height * 0.16)} />
            <path className="st-draw__failed" d={line(failed, height * 0.34)} />
            <path
              className="st-draw__failed st-draw__failed--dot"
              d={dots(failed.map((x) => [x * (width - 6) + 3, middle - height * 0.34]))}
            />
          </>
        );
      }}
    </Draw>
  );
}

/** One dot is one person. All rows draw them equally large, as large as the fullest row allows. */
export function People({ kinds, most }: { kinds: { count: number; size: number; color: string }[]; most: number }) {
  return (
    <Draw>
      {({ width, height }) => {
        const pitch = Math.max(3, Math.min(16, Math.floor(Math.sqrt((width * height) / Math.max(1, most)) * 0.94)));
        const rows = Math.max(1, Math.floor(height / pitch));
        const all = kinds.flatMap((kind, index) => Array.from({ length: kind.count }, () => index));
        const used = Math.min(rows, Math.ceil(all.length / Math.floor(width / pitch)));
        const lines = Math.max(used, Math.min(rows, 3));
        const top = (height - lines * pitch) / 2;
        return kinds.map((kind, index) => (
          <path
            key={index}
            className="st-draw__people"
            strokeWidth={Math.max(2, (pitch - 2) * kind.size)}
            style={{ stroke: kind.color }}
            d={dots(
              all.flatMap((item, at): [number, number][] =>
                item === index ? [[(Math.floor(at / lines) + 0.5) * pitch, top + ((at % lines) + 0.5) * pitch]] : [],
              ),
            )}
          />
        ));
      }}
    </Draw>
  );
}

/** The stock going down week by week at today's pace, and where it meets the minimum. */
export function Falling({
  weeks,
  low,
  end,
}: {
  /** Until it is empty. */ weeks: number;
  /** Until the minimum is reached. */ low: number;
  end: number;
}) {
  return (
    <Draw>
      {({ width, height }) => {
        const x = (week: number) => (week / end) * width;
        const level = (week: number) => 3 + (height - 4) * Math.min(1, week / weeks);
        const shape = (a: number, b: number) => `M${x(a)} ${height - 1}V${level(a)}L${x(b)} ${level(b)}V${height - 1}Z`;
        const last = Math.min(end, weeks);
        const mark = Math.min(last, Math.max(0, low));
        return (
          <>
            <line className="st-draw__base" x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} />
            {mark > 0 && <path className="st-draw__area" d={shape(0, mark)} />}
            {mark < last && <path className="st-draw__danger" d={shape(mark, last)} />}
            <path className="st-draw__edge" d={`M0 ${level(0)}L${x(last)} ${level(last)}`} />
            {low > 0 && low < end && <path className="st-draw__mean" d={`M${x(low)} ${level(low)}V${height - 1}`} />}
          </>
        );
      }}
    </Draw>
  );
}

/** A shelf that is to be filled: what is there, what is missing, and the minimum. */
export function Fill({ there, minimum, target }: { there: number; minimum: number; target: number }) {
  return (
    <Draw>
      {({ width, height }) => {
        const high = Math.min(28, height - 8);
        const top = (height - high) / 2;
        const x = (value: number) => Math.min(1, value / target) * (width - 2) + 1;
        return (
          <>
            <rect className="st-draw__missing" x={1} y={top} width={width - 2} height={high} rx={3} />
            <rect className="st-draw__solid" x={1} y={top} width={Math.max(3, x(there) - 1)} height={high} rx={3} />
            <line className="st-draw__mean-edge" x1={x(minimum)} x2={x(minimum)} y1={top - 4} y2={top + high + 4} />
            <line className="st-draw__mean" x1={x(minimum)} x2={x(minimum)} y1={top - 4} y2={top + high + 4} />
          </>
        );
      }}
    </Draw>
  );
}

export type Block = {
  id: string;
  name: string;
  value: number;
  text: string;
  note?: string;
  change?: ReactNode;
  color?: string;
  parts?: number[];
};
type Placed = { block: Block; x: number; y: number; width: number; height: number };
/** Squares as far as possible, largest first, each as large as its value. */
function place(blocks: Block[], width: number, height: number): Placed[] {
  const total = blocks.reduce((all, block) => all + block.value, 0);
  const result: Placed[] = [];
  let rest = blocks.map((block) => ({ block, area: (block.value / total) * width * height }));
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  const worst = (row: typeof rest, side: number) => {
    const all = row.reduce((sum, item) => sum + item.area, 0);
    return Math.max(
      ...row.map((item) => {
        const length = (item.area / all) * side;
        const deep = all / side;
        return Math.max(length / deep, deep / length);
      }),
    );
  };
  while (rest.length) {
    const side = Math.min(w, h);
    let take = 1;
    while (take < rest.length && worst(rest.slice(0, take + 1), side) <= worst(rest.slice(0, take), side)) take += 1;
    const row = rest.slice(0, take);
    rest = rest.slice(take);
    const all = row.reduce((sum, item) => sum + item.area, 0);
    const deep = all / side;
    let along = 0;
    for (const item of row) {
      const length = (item.area / all) * side;
      result.push(
        w >= h
          ? { block: item.block, x, y: y + along, width: deep, height: length }
          : { block: item.block, x: x + along, y, width: length, height: deep },
      );
      along += length;
    }
    if (w >= h) {
      x += deep;
      w -= deep;
    } else {
      y += deep;
      h -= deep;
    }
  }
  return result;
}
/** Shares of a whole as areas. */
const OTHERS = 'others';
export function Blocks({
  blocks,
  selected,
  onSelect,
  label,
}: {
  blocks: Block[];
  selected?: string;
  onSelect: (id: string) => void;
  label: string;
}) {
  const say = useSay();
  const paper = useMode() !== null;
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const full = blocks.filter((block) => block.value > 0).sort((a, b) => b.value - a.value);
  const most = paper && size.width < 400 ? 7 : 12;
  // Too many areas are too small to read: the small ones become one area, which opens into its own picture.
  const left = full.slice(round * most);
  const folds = left.length > most + 2;
  const rest = folds ? left.slice(most) : [];
  const real = folds
    ? [
        ...left.slice(0, most),
        {
          id: OTHERS,
          name: `${rest.length} others`,
          value: sum(rest.map((block) => block.value)),
          text: euro(sum(rest.map((block) => block.value))),
          color: 'var(--st-other)',
        },
      ]
    : left;
  if (!real.length) return <p className="st-quiet">{say('Nothing in this period.')}</p>;
  return (
    <div className={round ? 'st-blocks has-back' : 'st-blocks'}>
      {round > 0 && (
        <button type="button" className="st-blocks__back" onClick={() => setRound(round - 1)}>
          <ArrowLeft />
          Back to the larger ones
        </button>
      )}
      <div className="st-blocks__field" ref={ref} role="group" aria-label={label}>
        {size.width > 0 &&
          size.height > 0 &&
          place(real, size.width, size.height).map(({ block, x, y, width, height }) => {
            const roomy = width > (paper ? 62 : 92) && height > (paper ? 50 : 68);
            const all = block.parts?.reduce((sum, part) => sum + part, 0) || 1;
            return (
              <button
                type="button"
                key={block.id}
                title={`${block.name}, ${block.text}`}
                aria-label={roomy ? undefined : `${block.name}, ${block.text}`}
                aria-pressed={block.id === selected}
                className={width > 170 && height > 130 ? 'is-large' : undefined}
                style={
                  {
                    insetInlineStart: x,
                    insetBlockStart: y,
                    inlineSize: width - 3,
                    blockSize: height - 3,
                    '--own': block.color ?? 'var(--st-solo)',
                  } as React.CSSProperties
                }
                onClick={() => (block.id === OTHERS ? setRound(round + 1) : onSelect(block.id))}
              >
                {roomy ? (
                  <>
                    <span>{say(block.name)}</span>
                    <strong>{say(block.text)}</strong>
                    {height > 96 && width > 92 && block.note && <small>{say(block.note)}</small>}
                    {height > 118 && width > 92 && block.change}
                  </>
                ) : width > (paper ? 44 : 76) && height > (block.parts ? 34 : 28) ? (
                  <span>{say(block.name)}</span>
                ) : null}
                {block.parts && (
                  <i>
                    {block.parts.map((part, index) => (
                      <b
                        key={index}
                        style={{ inlineSize: `${(part / all) * 100}%`, background: `var(--st-${index + 1})` }}
                      />
                    ))}
                  </i>
                )}
              </button>
            );
          })}
      </div>
    </div>
  );
}

export type Point = {
  id: string;
  at: number;
  value: number;
  color: string;
  title: string;
  lines: [text: string, name: string][];
};
export type Zone = { from: number; to: number; name: string; note: string };
/** Every single thing as a dot: when it happened and how much it is about. The time is divided into named zones. */
export function Points({
  points,
  zones,
  axis,
  format,
  selected,
  onSelect,
  label,
}: {
  points: Point[];
  zones: Zone[];
  axis: Tick[];
  format: (value: number) => string;
  selected?: string;
  onSelect: (id: string) => void;
  label: string;
}) {
  const say = useSay();
  const [over, setOver] = useState<string>();
  const tip = points.find((point) => point.id === over);
  const most = Math.max(1, ...points.map((point) => point.value));
  const step = [0.5, 1, 2, 5, 10, 20, 50, 100].find((item) => most / item <= 5) ?? 200;
  const top = (Math.floor(most / step) + 1) * step;
  return (
    <div className="st-points" role="group" aria-label={label}>
      <div className="st-points__axis" aria-hidden="true">
        {Array.from({ length: Math.round(top / step) + 1 }, (_, index) => (
          <span key={index} style={{ insetBlockEnd: `${((index * step) / top) * 100}%` }}>
            {say(format(index * step).replace('.00', ''))}
          </span>
        ))}
      </div>
      <div className="st-points__zones">
        {zones.map((zone) => (
          <div
            key={zone.name}
            style={{ insetInlineStart: `${zone.from * 100}%`, inlineSize: `${(zone.to - zone.from) * 100}%` }}
          >
            <strong>{say(zone.name)}</strong>
            <span>{say(zone.note)}</span>
          </div>
        ))}
      </div>
      <div className="st-points__plot">
        {Array.from({ length: Math.round(top / step) + 1 }, (_, index) => (
          <hr
            key={index}
            className={index ? undefined : 'is-zero'}
            style={{ insetBlockEnd: `${((index * step) / top) * 100}%` }}
          />
        ))}
        {zones
          .filter((zone) => zone.from > 0)
          .map((zone) => (
            <i key={zone.name} style={{ insetInlineStart: `${zone.from * 100}%` }} />
          ))}
        {points.map((point) => (
          <button
            type="button"
            key={point.id}
            aria-pressed={point.id === selected}
            aria-label={`${point.title}, ${point.lines.map(([text]) => text).join(', ')}`}
            style={
              {
                insetInlineStart: `${point.at * 100}%`,
                insetBlockEnd: `${(point.value / top) * 100}%`,
                '--own': point.color,
              } as React.CSSProperties
            }
            onPointerEnter={() => setOver(point.id)}
            onPointerLeave={() => setOver(undefined)}
            onFocus={() => setOver(point.id)}
            onBlur={() => setOver(undefined)}
            onClick={() => onSelect(point.id)}
          >
            <b />
          </button>
        ))}
        {tip && (
          <div
            className="st-tip"
            aria-hidden="true"
            style={{
              insetBlockStart: 'auto',
              insetBlockEnd: `min(calc(100% - 6rem), ${(tip.value / top) * 100}%)`,
              ...(tip.at > 0.5
                ? { insetInlineEnd: `calc(${(1 - tip.at) * 100}% + 1rem)` }
                : { insetInlineStart: `calc(${tip.at * 100}% + 1rem)` }),
            }}
          >
            <span>{tip.title}</span>
            {tip.lines.map(([text, name], index) => (
              <span key={text + name} className="st-tip__line">
                <i style={{ background: index ? 'transparent' : tip.color }} />
                <strong>{text}</strong>
                <span>{name}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="st-points__labels" aria-hidden="true">
        {axis.map((tick) => (
          <span
            key={tick.at}
            className={tick.at > 0.94 ? 'is-end' : undefined}
            style={tick.at > 0.94 ? { insetInlineEnd: 0 } : { insetInlineStart: `${tick.at * 100}%` }}
          >
            {say(tick.label)}
          </span>
        ))}
      </div>
    </div>
  );
}

export type Level = {
  id: string;
  name: string;
  note: string;
  text: string;
  total: number;
  recent: number;
  earlier: number;
};
/** Equally tall columns that fill up: all of them are the whole, so the levels can be compared across very different sizes. */
export function Levels({
  columns,
  selected,
  onSelect,
  label,
}: {
  columns: Level[];
  selected?: string;
  onSelect: (id: string) => void;
  label: string;
}) {
  const say = useSay();
  const least = useMode() ? 0.13 : 0.055;
  return (
    <div className="st-levels" role="group" aria-label={label}>
      {columns.map((item) => {
        const rest = item.total - item.recent - item.earlier;
        const part = (value: number, kind: string) =>
          value > 0 && (
            <i className={`is-${kind}`} style={{ flexGrow: value }}>
              {value / item.total > least && value}
            </i>
          );
        return (
          <button
            type="button"
            key={item.id}
            aria-pressed={item.id === selected}
            aria-label={`${item.name}, ${item.text} of ${item.note}: ${item.recent} in the last 4 weeks, ${item.earlier} earlier, ${rest} not`}
            onClick={() => onSelect(item.id)}
          >
            <strong>{say(item.text)}</strong>
            <span>
              {part(rest, 'rest')}
              {part(item.earlier, 'earlier')}
              {part(item.recent, 'recent')}
            </span>
            <span className="st-lines">
              <strong>{say(item.name)}</strong>
              <small>{say(item.note)}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A legend with the shapes of a picture. */
export const Keys = ({
  items,
}: {
  items: [
    kind: 'box' | 'soft' | 'bad' | 'dot' | 'ring' | 'mean' | 'line' | 'dash' | 'fine' | 'idle' | 'danger' | 'empty',
    text: string,
    color?: string,
  ][];
}) => {
  const say = useSay();
  return (
    <ul className="st-legend">
      {items.map(([kind, text, color]) => (
        <li key={text}>
          <i className={`st-key st-key--${kind}`} style={color ? { background: color } : undefined} />
          {say(text)}
        </li>
      ))}
    </ul>
  );
};

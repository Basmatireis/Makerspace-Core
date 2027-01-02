// PROTOTYPE: turns a question (what, split by what, over what) into the rows of a chart, for Explore and for the report.
import { weekdayOf } from './data';
import { bucketsOf, dimension, fixedOrder, measure, split, stepOf, sum, WEEKDAYS, within, type DateRange, type Slice } from './compute';
import type { Series } from './charts';
import type { View } from './store';

export const OVERS = [{ id: 'time', label: 'Over time' }, { id: 'weekday', label: 'By weekday' }, { id: 'hour', label: 'By hour started' }, { id: 'total', label: 'As a total' }] as const;
export type Question = Pick<View, 'measure' | 'by' | 'over'>;
/** The question as a sentence: also the title of the chart, the copy and the saved view. */
export const sentence = (view: Question, t: (text: string) => string = (text) => text) => `${t(measure(view.measure).label)}${view.by === 'none' ? '' : ` ${t('by')} ${t(dimension(view.by).label.toLowerCase())}`}${view.over === 'total' ? '' : `, ${t(OVERS.find((item) => item.id === view.over)!.label.toLowerCase())}`}`;

type Data = { now: Slice; then: Slice | null; shift: number; range: DateRange };
type Point = { label: string; title: string; of: (data: Slice, old?: boolean) => Slice; closed?: string; events: string[] };
export function answerOf(view: Question, { now, then, shift, range }: Data) {
  const what = measure(view.measure); const dim = view.by === 'none' ? null : dimension(view.by);
  const step = stepOf(range);
  const axis: Point[] = view.over === 'time'
    ? bucketsOf(range, step).map((bucket) => ({ label: bucket.label, title: bucket.title, closed: bucket.closed, events: bucket.events, of: (data, old) => within(data, bucket, old ? shift : 0) }))
    : view.over === 'weekday' ? [0, 1, 2, 3, 4, 5, 6].map((day) => ({ label: WEEKDAYS[day], title: WEEKDAYS[day], events: [], of: (data) => ({ jobs: data.jobs.filter((job) => weekdayOf(job.day) === day), days: data.days.filter((item) => item.weekday === day) }) }))
      : view.over === 'hour' ? Array.from({ length: 13 }, (_, index) => index + 9).map((hour) => ({ label: `${hour}:00`, title: `${hour}:00 – ${hour + 1}:00`, events: [], of: (data) => ({ jobs: data.jobs.filter((job) => Math.floor(job.start) === hour), days: [] }) }))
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
  const first = view.over === 'weekday' ? 'Weekday' : view.over === 'hour' ? 'Hour started' : step[0].toUpperCase() + step.slice(1);
  return { what, dim, axis, parts, series, before, oldParts, first, hidden: what.rate && view.over !== 'total' ? rest.length : 0 };
}
/** The same rows for the table and the file. */
export function tableOf(view: Question, answer: ReturnType<typeof answerOf>, then: Slice | null, versus: string) {
  const { what, dim, axis, parts, series, before, oldParts, first } = answer;
  if (view.over === 'total') return { head: [dim?.label ?? '', what.label, ...(then ? [versus] : [])], rows: dim ? parts.map((part) => [part.name, part.value, ...(then ? [oldParts?.get(part.key) ?? 0] : [])]) : [['All', series[0].values[0], ...(then ? [what.value(then)] : [])]] };
  return { head: [first, ...series.map((item) => item.name), ...(before ? [versus] : [])], rows: axis.map((item, index) => [item.title, ...series.map((entry) => entry.values[index]), ...(before ? [before[index]] : [])]) };
}

// PROTOTYPE: everything the pages show is calculated here from the rows in data.ts.
import { addDays, addMonths, dayMonthLabel, daysBetween, monthLabel, weekStart, type DateRange } from '../src/features/machinelogbook/statistics/period';
import { ARTICLES, BREAKS, EVENTS, FIRST_DAY, GROUPS, isOut, JOBS, MACHINES, MATERIALS, OPEN_DAYS, OUTCOMES, PART_TYPES, STOCK, TODAY, weekdayOf, type Job, type OpenDay } from './data';

export type { DateRange };
export type Filter = Record<string, string[]>;
export type Compare = 'year' | 'before' | 'none';
export type Slice = { jobs: Job[]; days: OpenDay[] };

export const LAST = addDays(TODAY, -1);
export const PERIODS: { id: string; label: string; range: DateRange }[] = [
  { id: 'semester', label: 'This semester', range: { from: '2026-10-01', to: LAST } },
  { id: 'last-semester', label: 'Summer semester 2026', range: { from: '2026-03-01', to: '2026-09-30' } },
  { id: 'winter', label: 'Winter semester 2025/26', range: { from: '2025-10-01', to: '2026-02-28' } },
  { id: 'academic', label: 'Academic year 2025/26', range: { from: '2025-10-01', to: '2026-09-30' } },
  { id: '30d', label: 'Last 30 days', range: { from: addDays(LAST, -29), to: LAST } },
  { id: '12m', label: 'Last 12 months', range: { from: addDays(addMonths(LAST, -12), 1), to: LAST } },
];
/** Oldest first, for the steps beside the period. */
export const SEMESTERS = [
  { id: 'custom', range: { from: '2024-10-01', to: '2025-02-28' } }, { id: 'custom', range: { from: '2025-03-01', to: '2025-09-30' } },
  ...['winter', 'last-semester', 'semester'].map((id) => { const { range } = PERIODS.find((item) => item.id === id)!; return { id, range }; }),
];
export const COMPARES: { id: Compare; label: string }[] = [
  { id: 'year', label: 'A year earlier' }, { id: 'before', label: 'The period before' }, { id: 'none', label: 'Nothing' },
];

/** Whole weeks, so that Mondays are compared with Mondays. */
export const shiftOf = (range: DateRange, compare: Compare) => (compare === 'year' ? 364 : Math.ceil(daysBetween(range.from, range.to) / 7) * 7);

const passes = (job: Job, filter: Filter) => (['machine', 'process', 'material', 'group'] as const).every((key) => !filter[key]?.length || filter[key].includes(job[key]));
export function slice(range: DateRange, filter: Filter): Slice {
  return {
    jobs: JOBS.filter((job) => job.day >= range.from && job.day <= range.to && passes(job, filter)),
    days: OPEN_DAYS.filter((open) => open.day >= range.from && open.day <= range.to),
  };
}
export function compared(range: DateRange, filter: Filter, compare: Compare): Slice | null {
  if (compare === 'none') return null;
  const shift = shiftOf(range, compare);
  if (addDays(range.from, -shift) < FIRST_DAY) return null;
  return slice({ from: addDays(range.from, -shift), to: addDays(range.to, -shift) }, filter);
}

export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
export const count = (value: number) => whole.format(value);
export const decimal = (value: number) => one.format(value);
export const hoursText = (value: number) => `${value < 10 ? one.format(value) : whole.format(value)} h`;
export const percent = (value: number) => `${value < 10 ? one.format(value) : whole.format(value)} %`;
export const euro = (value: number) => `${value < 0 ? '−' : ''}€${(Math.abs(value) >= 100 ? whole : new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })).format(Math.abs(value))}`;

export type Measure = {
  id: string; label: string; format: (value: number) => string; source: 'jobs' | 'days';
  /** Whether more is good news (1), bad news (-1) or neither (0). */
  good: 1 | -1 | 0;
  /** Rates and averages cannot be added up or stacked. */
  rate?: boolean; value: (data: Slice) => number; hint: string;
};
const finished = (jobs: Job[]) => jobs.filter((job) => job.outcome !== 'Cancelled').length;
export const MEASURES: Measure[] = [
  { id: 'visitors', label: 'Visits', format: count, source: 'days', good: 1, value: ({ days }) => sum(days.map((day) => day.visitors)), hint: 'Check-ins on open days. Somebody who comes on three days counts three times.' },
  { id: 'jobs', label: 'Jobs', format: count, source: 'jobs', good: 1, value: ({ jobs }) => jobs.length, hint: 'Jobs started in the period.' },
  { id: 'hours', label: 'Machine hours', format: hoursText, source: 'jobs', good: 1, value: ({ jobs }) => sum(jobs.map((job) => job.hours)), hint: 'Time the machines ran for these jobs.' },
  { id: 'failure', label: 'Failed jobs', format: percent, source: 'jobs', good: -1, rate: true, value: ({ jobs }) => (finished(jobs) ? (jobs.filter((job) => job.outcome === 'Failed').length / finished(jobs)) * 100 : 0), hint: 'Share of the jobs that ended, without cancelled ones.' },
  { id: 'charged', label: 'Charged', format: euro, source: 'jobs', good: 1, value: ({ jobs }) => sum(jobs.map((job) => job.charged)), hint: 'Prices of the jobs after discounts.' },
  { id: 'left', label: 'Left after material', format: euro, source: 'jobs', good: 1, value: ({ jobs }) => sum(jobs.map((job) => job.charged - job.cost)), hint: 'Charged minus what the material cost, failed jobs included.' },
  { id: 'cost', label: 'Material cost', format: euro, source: 'jobs', good: 0, value: ({ jobs }) => sum(jobs.map((job) => job.cost)), hint: 'Purchase price of the material used.' },
  { id: 'lost', label: 'Material lost', format: euro, source: 'jobs', good: -1, value: ({ jobs }) => sum(jobs.filter((job) => job.outcome !== 'Successful').map((job) => job.cost)), hint: 'Purchase price of the material in failed and cancelled jobs.' },
  { id: 'length', label: 'Average length', format: hoursText, source: 'jobs', good: 0, rate: true, value: ({ jobs }) => { const done = jobs.filter((job) => job.outcome === 'Successful'); return done.length ? sum(done.map((job) => job.hours)) / done.length : 0; }, hint: 'Of the jobs that succeeded. Failed ones stop early and would make it look shorter.' },
  { id: 'perhour', label: 'Charged per machine hour', format: euro, source: 'jobs', good: 1, rate: true, value: ({ jobs }) => { const hours = sum(jobs.map((job) => job.hours)); return hours ? sum(jobs.map((job) => job.charged)) / hours : 0; }, hint: 'Everything charged, divided by the time the machines ran.' },
  { id: 'people', label: 'People with a job', format: count, source: 'jobs', good: 1, rate: true, value: ({ jobs }) => new Set(jobs.map((job) => job.person)).size, hint: 'Different customers. Each person counts once in every group.' },
  { id: 'average', label: 'Average price', format: euro, source: 'jobs', good: 0, rate: true, value: ({ jobs }) => { const paid = jobs.filter((job) => job.charged > 0); return paid.length ? sum(paid.map((job) => job.charged)) / paid.length : 0; }, hint: 'Of the jobs that were charged.' },
  { id: 'inside', label: 'People in the lab', format: decimal, source: 'days', good: 0, rate: true, value: ({ days }) => { const all = days.flatMap((day) => day.people); return all.length ? sum(all) / all.length : 0; }, hint: 'Average over the hours the lab was open.' },
];
export const measure = (id: string) => MEASURES.find((item) => item.id === id) ?? MEASURES[1];

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export type Dimension = { id: string; label: string; source: 'jobs' | 'both'; of: (job: Job) => string; name: (key: string) => string; order?: string[]; filter?: boolean };
const same = (key: string) => key;
/** Keeps the colours of machines and materials the same when the period or the filters change. */
export const fixedOrder = (key: string) => { const all = [...MACHINES.map((item) => item.id), ...new Set(MACHINES.map((item) => item.process)), ...MATERIALS.map((item) => item.id)]; return all.indexOf(key); };
const machineName = (id: string) => MACHINES.find((item) => item.id === id)?.name ?? id;
const materialName = (id: string) => MATERIALS.find((item) => item.id === id)?.name ?? 'Without material';
const HOURS = Array.from({ length: 14 }, (_, index) => String(index + 9));
export const DIMENSIONS: Dimension[] = [
  { id: 'machine', label: 'Machine', source: 'jobs', of: (job) => job.machine, name: machineName, filter: true },
  { id: 'process', label: 'Process', source: 'jobs', of: (job) => job.process, name: same, filter: true },
  { id: 'material', label: 'Material', source: 'jobs', of: (job) => job.material, name: materialName, filter: true },
  { id: 'group', label: 'Pricing group', source: 'jobs', of: (job) => job.group, name: same, order: [...GROUPS], filter: true },
  { id: 'outcome', label: 'Outcome', source: 'jobs', of: (job) => job.outcome, name: same, order: [...OUTCOMES] },
  { id: 'weekday', label: 'Weekday', source: 'both', of: (job) => String(weekdayOf(job.day)), name: (key) => WEEKDAYS[Number(key)], order: ['0', '1', '2', '3', '4', '5', '6'] },
  { id: 'hour', label: 'Hour started', source: 'jobs', of: (job) => String(Math.floor(job.start)), name: (key) => `${key}:00`, order: HOURS },
];
export const dimension = (id: string) => DIMENSIONS.find((item) => item.id === id) ?? DIMENSIONS[0];
export const dimensionsOf = (item: Measure) => DIMENSIONS.filter((dim) => (item.source === 'jobs' ? !(item.id === 'failure' && dim.id === 'outcome') : dim.source === 'both'));

/** The parts of a slice by one dimension, largest first unless the dimension has an order of its own. */
export function split(data: Slice, dim: Dimension, by: Measure) {
  const parts = new Map<string, Slice>();
  const part = (key: string) => { if (!parts.has(key)) parts.set(key, { jobs: [], days: [] }); return parts.get(key)!; };
  if (by.source === 'jobs') for (const job of data.jobs) part(dim.of(job)).jobs.push(job);
  else for (const day of data.days) part(String(day.weekday)).days.push(day);
  const rows = [...parts].map(([key, rest]) => ({ key, name: dim.name(key), data: rest, value: by.value(rest) }));
  return dim.order ? rows.sort((a, b) => dim.order!.indexOf(a.key) - dim.order!.indexOf(b.key)) : rows.sort((a, b) => b.value - a.value);
}

export type Step = 'day' | 'week' | 'month';
export const stepOf = (range: DateRange): Step => { const days = daysBetween(range.from, range.to); return days <= 31 ? 'day' : days <= 220 ? 'week' : 'month'; };
const keyOf = (day: string, step: Step) => (step === 'day' ? day : step === 'week' ? weekStart(day) : day.slice(0, 7));
export type Bucket = { key: string; label: string; title: string; from: string; to: string; closed?: string; events: string[] };
export function bucketsOf(range: DateRange, step: Step): Bucket[] {
  const keys: string[] = [];
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) { const key = keyOf(day, step); if (keys[keys.length - 1] !== key) keys.push(key); }
  return keys.map((key) => {
    const first = step === 'month' ? `${key}-01` : key;
    const last = step === 'day' ? key : step === 'week' ? addDays(key, 6) : addDays(addMonths(first, 1), -1);
    const breaks = BREAKS.find(([from, to]) => from <= addDays(first, step === 'week' ? 2 : 0) && to >= (step === 'week' ? addDays(first, 4) : last));
    return {
      key, from: first < range.from ? range.from : first, to: last > range.to ? range.to : last,
      label: step === 'month' ? monthLabel(key) : dayMonthLabel(first), title: step === 'month' ? monthLabel(key) : step === 'week' ? `${dayMonthLabel(first)} – ${dayMonthLabel(last)}` : `${WEEKDAYS[weekdayOf(key)]}, ${dayMonthLabel(key)}`,
      closed: breaks?.[2], events: EVENTS.filter(([day]) => day >= first && day <= last && day >= range.from && day <= range.to).map(([, name]) => name),
    };
  });
}
export function within(data: Slice, bucket: { from: string; to: string }, shift = 0): Slice {
  const from = addDays(bucket.from, -shift); const to = addDays(bucket.to, -shift);
  return { jobs: data.jobs.filter((job) => job.day >= from && job.day <= to), days: data.days.filter((day) => day.day >= from && day.day <= to) };
}

/** "+12 %" against the comparison, and whether that is good news. */
export function change(by: Measure, now: number, then: number | null) {
  if (then === null) return null;
  const difference = now - then;
  const points = by.id === 'failure';
  const relative = then ? (difference / Math.abs(then)) * 100 : 0;
  const small = !then ? !difference : points ? Math.abs(difference) < 0.5 : Math.abs(relative) < 1;
  const sign = difference > 0 ? '+' : '−';
  const text = small ? 'About the same' : points ? `${sign}${decimal(Math.abs(difference))} ${decimal(Math.abs(difference)) === '1' ? 'point' : 'points'}` : then ? `${sign}${count(Math.abs(relative))} %` : 'New';
  return { text, difference, tone: small || by.good === 0 ? 'flat' : Math.sign(difference) === by.good ? 'good' : 'bad' } as const;
}

/** Open hours of the lab, and how many of them a machine was running. */
const openHours = (days: OpenDay[]) => sum(days.map((day) => day.to - day.from));
const HOUR = 3_600_000;
export function busyWhileOpen(machine: string, data: Slice) {
  // Runs of the day before may reach into the open hours, so all jobs of the machine count, not only the filtered ones.
  const open = openHours(data.days);
  if (!open) return 0;
  const jobs = JOBS.filter((job) => job.machine === machine);
  let hours = 0;
  for (const day of data.days) {
    const at = Date.parse(`${day.day}T00:00:00Z`) / HOUR;
    const near = jobs.filter((job) => job.day <= day.day && job.day >= addDays(day.day, -2));
    for (const job of near) {
      const start = Date.parse(`${job.day}T00:00:00Z`) / HOUR + job.start;
      hours += Math.max(0, Math.min(start + job.hours, at + day.to) - Math.max(start, at + day.from));
    }
  }
  return (hours / open) * 100;
}
/** Of every quarter of an hour the lab was open: how many printers were in use, and how often no usable one was free. */
export function printersAtOnce(data: Slice) {
  const printers = MACHINES.filter((machine) => machine.printer);
  const quarters = printers.map(() => 0).concat(0);
  const full: Record<string, [number, number]> = {};
  let none = 0; let total = 0;
  for (const day of data.days) {
    const at = Date.parse(`${day.day}T00:00:00Z`) / HOUR;
    const near = JOBS.filter((job) => job.process === '3D printing' && job.day <= day.day && job.day >= addDays(day.day, -2));
    const usable = printers.filter((machine) => (!machine.since || machine.since <= day.day) && !isOut(machine.id, day.day)).length;
    for (let time = day.from; time < day.to; time += 0.25) {
      const running = new Set(near.filter((job) => { const start = Date.parse(`${job.day}T00:00:00Z`) / HOUR + job.start; return start <= at + time && start + job.hours > at + time; }).map((job) => job.machine)).size;
      const key = `${day.weekday}-${Math.floor(time)}`;
      full[key] ??= [0, 0]; full[key][1] += 1; total += 1; quarters[running] += 1;
      if (running >= usable) { none += 1; full[key][0] += 1; }
    }
  }
  return { running: quarters.map((value) => (total ? (value / total) * 100 : 0)), noneFree: total ? (none / total) * 100 : 0, hours: none / 4, full };
}

/** Average people and staff per weekday and hour. */
export function occupancy(days: OpenDay[]) {
  const cells = new Map<string, { weekday: number; hour: number; people: number[]; staff: number[]; days: string[] }>();
  for (const day of days) day.people.forEach((people, index) => {
    const key = `${day.weekday}-${day.from + index}`;
    if (!cells.has(key)) cells.set(key, { weekday: day.weekday, hour: day.from + index, people: [], staff: [], days: [] });
    const cell = cells.get(key)!;
    cell.people.push(people); cell.staff.push(day.staff); cell.days.push(day.day);
  });
  return [...cells.values()].map((cell) => ({ ...cell, average: sum(cell.people) / cell.people.length, most: Math.max(...cell.people), perStaff: sum(cell.people) / sum(cell.staff) }));
}

export type Stocked = { id: string; type: string; name: string; unit: string; stock: number; minimum: number; perWeek: number; weeks: number; need: number; costs: number };
/** How long every article lasts at the pace of the last eight open weeks, and what is missing for the next ten. The shortest first. */
export function stocked(filter: Filter): Stocked[] {
  return ARTICLES.filter((item) => !filter.material?.length || filter.material.includes(item.type)).map((item) => {
    const { stock, minimum, perWeek, unit } = STOCK.get(item.id)!; const info = MATERIALS.find((entry) => entry.id === item.type); const need = perWeek ? Math.max(0, Math.ceil(perWeek * 10 + minimum - stock)) : 0;
    return { id: item.id, type: item.type, name: `${info?.name ?? PART_TYPES.find((entry) => entry.id === item.type)?.name ?? item.type} ${item.variant}, ${item.name}`, unit, stock, minimum, perWeek, weeks: perWeek ? stock / perWeek : Infinity, need, costs: need * (item.cost ?? info?.cost ?? 0) };
  }).sort((a, b) => a.weeks - b.weeks);
}

export type Finding = { id: string; tone: 'bad' | 'good' | 'info'; text: string; why: string; go: string; figure: string; pick?: string };
/** The rules behind "What stands out": each one compares with what is usual and stays silent below its threshold. */
export function findings(range: DateRange, filter: Filter, compare: Compare): Finding[] {
  const now = slice(range, filter); const then = compared(range, filter, compare);
  const list: (Finding & { weight: number })[] = [];
  const current = range.to >= addDays(TODAY, -8);
  const against = compare === 'year' ? 'a year earlier' : 'the period before';
  const failed = measure('failure');
  for (const machine of MACHINES) {
    const jobs = now.jobs.filter((job) => job.machine === machine.id);
    const recent = jobs.filter((job) => job.day >= addDays(range.to, -60));
    const usual = JOBS.filter((job) => job.machine === machine.id && job.day < addDays(range.to, -60));
    const rate = failed.value({ jobs: recent, days: [] }); const before = failed.value({ jobs: usual, days: [] });
    if (recent.length >= 25 && rate > before * 1.7 && rate > 12) {
      list.push({ id: `fail-${machine.id}`, tone: 'bad', weight: rate, text: `${machine.name} fails ${decimal(rate / before)} times as often as usual`, why: `${count(rate)} % of its jobs in the last 60 days, usually ${count(before)} %.`, go: 'jobs', figure: 'failure', pick: machine.id });
    }
  }
  if (!filter.process?.length && !filter.machine?.length) {
    const cells = occupancy(now.days).filter((cell) => cell.people.length >= 3);
    const fullest = [...cells].sort((a, b) => b.perStaff - a.perStaff)[0];
    if (fullest) list.push({ id: 'full', tone: 'info', weight: 21, text: `${WEEKDAYS[fullest.weekday]} at ${fullest.hour}:00 is the fullest hour`, why: `${count(fullest.average)} people on average, that is ${count(fullest.perStaff)} for each person on shift.`, go: 'visitors', figure: 'shift', pick: `${fullest.weekday}-${fullest.hour}` });
    const printers = printersAtOnce(now); const earlier = then && printersAtOnce(then);
    if (printers.noneFree > 8) list.push({ id: 'printers', tone: 'info', weight: 20, text: `No printer was free ${count(printers.noneFree)} % of the time the lab was open`, why: `That is ${count(printers.hours)} hours.${earlier ? ` ${against[0].toUpperCase()}${against.slice(1)} it was ${count(earlier.noneFree)} %.` : ''}`, go: 'machines', figure: 'free' });
  }
  // What is in stock today says nothing about a period that is over.
  const short = current ? stocked(filter).filter((item) => item.weeks < 3) : [];
  if (short.length) list.push({ id: 'stock', tone: 'bad', weight: 20, text: short.length === 1 ? `${short[0].name} lasts ${short[0].weeks < 1.5 ? 'about one more week' : `about ${count(short[0].weeks)} more weeks`}` : `${short.length} articles last less than 3 weeks`, why: short.length === 1 ? `${count(short[0].stock)} ${short[0].unit} in stock.` : `The shortest: ${short.slice(0, 3).map((item) => item.name).join('; ')}.`, go: 'material', figure: 'stock', pick: short[0].id });
  if (then) {
    for (const machine of MACHINES) {
      const a = now.jobs.filter((job) => job.machine === machine.id).length; const b = then.jobs.filter((job) => job.machine === machine.id).length;
      if (b >= 15 && a > b * 1.5) list.push({ id: `grow-${machine.id}`, tone: 'good', weight: 12, text: `${machine.name} is used much more`, why: `${count(a)} jobs, ${count(b)} ${against}.`, go: 'machines', figure: 'hours', pick: machine.id });
    }
  }
  const open = now.jobs.filter((job) => !job.billed && job.charged > 0 && job.day < addDays(TODAY, -13));
  const amount = sum(open.map((job) => job.charged));
  if (amount > 30) list.push({ id: 'unbilled', tone: 'bad', weight: 14, text: `${euro(amount)} from finished jobs is not on any order`, why: `${count(open.length)} jobs, all older than two weeks.`, go: 'money', figure: 'open' });
  return list.sort((a, b) => b.weight - a.weight);
}

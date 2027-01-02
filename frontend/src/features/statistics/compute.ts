// Every figure of the statistics pages is calculated here from the rows in data.ts.
import { semesterRange } from '../../app/period';
import {
  at,
  hoursOn,
  NO_GROUP,
  OUTCOME_ORDER,
  weekdayOf,
  type Dataset,
  type Job,
  type OpenDay,
  type Run,
} from './data';
import { addDays, addMonths, dayMonthLabel, daysBetween, monthLabel, weekStart, type DateRange } from './period';

export type { DateRange };
export const FILTERS = ['process', 'machine', 'material', 'group'] as const;
export type Filter = Record<string, string[]>;
export type Compare = 'year' | 'before' | 'none';
/** What is left after period and filters. */
export type Slice = { data: Dataset; jobs: Job[]; runs: Run[]; days: OpenDay[] };

const semesterName = ({ from }: DateRange) => {
  const year = Number(from.slice(0, 4));
  return from.slice(5, 7) === '10' ? `Winter semester ${year}/${String(year + 1).slice(2)}` : `Summer semester ${year}`;
};
export function periodsOn(today: string): { id: string; label: string; range: DateRange }[] {
  const semester = semesterRange(today, 0);
  const last = semesterRange(today, -1);
  const before = semesterRange(today, -2);
  // The academic year that is over: the two semesters before the running one, or before the one that began with it.
  const winter = semester.from.slice(5, 7) === '10' ? before : semesterRange(today, -3);
  const year = Number(winter.from.slice(0, 4));
  return [
    { id: 'semester', label: 'This semester', range: { from: semester.from, to: today } },
    { id: 'last-semester', label: semesterName(last), range: last },
    { id: 'before-last-semester', label: semesterName(before), range: before },
    {
      id: 'academic',
      label: `Academic year ${year}/${String(year + 1).slice(2)}`,
      range: { from: winter.from, to: `${year + 1}-09-30` },
    },
    { id: '30d', label: 'Last 30 days', range: { from: addDays(today, -29), to: today } },
    { id: '12m', label: 'Last 12 months', range: { from: addDays(addMonths(today, -12), 1), to: today } },
  ];
}
export const COMPARES: { id: Compare; label: string }[] = [
  { id: 'year', label: 'A year earlier' },
  { id: 'before', label: 'The period before' },
  { id: 'none', label: 'Nothing' },
];

/** Whole weeks, so that Mondays are compared with Mondays. */
export const shiftOf = (range: DateRange, compare: Compare) =>
  compare === 'year' ? 364 : Math.ceil(daysBetween(range.from, range.to) / 7) * 7;

const among = (filter: Filter, key: string, ids: string[]) =>
  !filter[key]?.length || ids.some((id) => filter[key].includes(id));
const passes = (job: Job, filter: Filter) =>
  among(filter, 'machine', [job.machine]) &&
  among(filter, 'process', [job.process]) &&
  among(
    filter,
    'material',
    job.uses.map((use) => use.type),
  ) &&
  among(filter, 'group', [job.group]);
/** A run without a job has no material and no pricing group. */
const runPasses = (run: Run, filter: Filter) =>
  among(filter, 'machine', [run.machine]) &&
  among(filter, 'process', [run.process]) &&
  among(filter, 'material', run.job?.uses.map((use) => use.type) ?? []) &&
  among(filter, 'group', run.job ? [run.job.group] : []);
const inside =
  ({ from, to }: { from: string; to: string }) =>
  ({ day }: { day: string }) =>
    day >= from && day <= to;
export function slice(data: Dataset, range: DateRange, filter: Filter): Slice {
  const during = inside(range);
  return {
    data,
    jobs: data.jobs.filter((job) => during(job) && passes(job, filter)),
    runs: data.runs.filter((run) => during(run) && runPasses(run, filter)),
    days: data.openDays.filter(during),
  };
}
export function compared(data: Dataset, range: DateRange, filter: Filter, compare: Compare): Slice | null {
  if (compare === 'none') return null;
  const shift = shiftOf(range, compare);
  if (addDays(range.from, -shift) < data.firstDay) return null;
  return slice(data, { from: addDays(range.from, -shift), to: addDays(range.to, -shift) }, filter);
}
/** Only these jobs and their runs. */
export const jobsOnly = (data: Dataset, jobs: Job[]): Slice => ({
  data,
  jobs,
  runs: jobs.flatMap((job) => job.runs),
  days: [],
});
/** One machine: its jobs, and everything it ran. */
export const ofMachine = (all: Slice, id: string): Slice => ({
  ...all,
  jobs: all.jobs.filter((job) => job.machine === id),
  runs: all.runs.filter((run) => run.machine === id),
});

export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
export const count = (value: number) => whole.format(value);
export const decimal = (value: number) => one.format(value);
export const hoursText = (value: number) => `${value < 10 ? one.format(value) : whole.format(value)} h`;
export const percent = (value: number) => `${value < 10 ? one.format(value) : whole.format(value)} %`;
export const euro = (value: number) =>
  `${value < 0 ? '−' : ''}€${(Math.abs(value) >= 100 ? whole : new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })).format(Math.abs(value))}`;

export const isFailed = (item: { outcome: string }) => item.outcome === 'Failed' || item.outcome === 'Partial failure';
/** Whether it came to an end that says something about the machine. */
export const isCounted = (item: { outcome: string }) => item.outcome !== 'Cancelled' && item.outcome !== 'Not recorded';
export const failedShare = (items: { outcome: string }[]) => {
  const counted = items.filter(isCounted).length;
  return counted ? (items.filter(isFailed).length / counted) * 100 : 0;
};

/** "14:30" for 14.5; hours after midnight start again at 0. */
export const clock = (time: number) => {
  const minutes = Math.round((((time % 24) + 24) % 24) * 60);
  return `${Math.floor(minutes / 60) % 24}:${String(minutes % 60).padStart(2, '0')}`;
};
/** One more decimal for small amounts, so that a third of a square metre is not nothing. */
const two = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });
export const amountText = (value: number, unit: string) =>
  `${value < 1 ? two.format(value) : value < 10 ? one.format(value) : whole.format(value)} ${unit}`;
/** "14 – 19 h", for narrow columns. */
export const openShort = ({ from, to }: OpenDay) =>
  Number.isInteger(from) && Number.isInteger(to) ? `${from} – ${to % 24 || 24} h` : `${clock(from)}–${clock(to)}`;
export const jobsText = (value: number) => `${count(value)} ${value === 1 ? 'job' : 'jobs'}`;
export const machinesText = (value: number) => `${value} ${value === 1 ? 'machine' : 'machines'}`;
/** Nothing was recorded of the jobs then, so there is nothing to compare with. */
export const comparable = (by: Measure, then: Slice | null) =>
  then !== null && (by.source === 'days' ? then.days.length > 0 : then.jobs.length + then.runs.length > 0);
export const openText = ({ from, to }: OpenDay) => `${clock(from)} – ${clock(to)}`;

export type Measure = {
  id: string;
  label: string;
  format: (value: number) => string;
  source: 'jobs' | 'days';
  /** Whether more is good news (1), bad news (-1) or neither (0). */
  good: 1 | -1 | 0;
  value: (slice: Slice) => number;
  hint: string;
};
const average = (values: number[]) => (values.length ? sum(values) / values.length : 0);
export const MEASURES: Measure[] = [
  {
    id: 'visitors',
    label: 'Visits',
    format: count,
    source: 'days',
    good: 1,
    value: ({ days }) => sum(days.map((day) => day.visitors)),
    hint: 'Check-ins on open days. Somebody who comes on three days counts three times.',
  },
  {
    id: 'jobs',
    label: 'Jobs',
    format: count,
    source: 'jobs',
    good: 1,
    value: ({ jobs }) => jobs.length,
    hint: 'Jobs started in the period.',
  },
  {
    id: 'hours',
    label: 'Machine hours',
    format: hoursText,
    source: 'jobs',
    good: 1,
    value: ({ runs }) => sum(runs.map((run) => run.hours)),
    hint: 'Time the machines ran.',
  },
  {
    id: 'failure',
    label: 'Failed jobs',
    format: percent,
    source: 'jobs',
    good: -1,
    value: ({ jobs }) => failedShare(jobs),
    hint: 'Failed in whole or in part. Cancelled jobs and jobs without a recorded outcome are left out.',
  },
  {
    id: 'charged',
    label: 'Charged',
    format: euro,
    source: 'jobs',
    good: 1,
    value: ({ jobs }) => sum(jobs.map((job) => job.charged)),
    hint: 'Prices of the jobs after discounts.',
  },
  {
    id: 'left',
    label: 'Left after material',
    format: euro,
    source: 'jobs',
    good: 1,
    value: ({ jobs }) => sum(jobs.map((job) => job.charged - job.cost)),
    hint: 'Charged minus what the material cost, failed jobs included.',
  },
  {
    id: 'cost',
    label: 'Material cost',
    format: euro,
    source: 'jobs',
    good: 0,
    value: ({ jobs }) => sum(jobs.map((job) => job.cost)),
    hint: 'Purchase price of the material used.',
  },
  {
    id: 'lost',
    label: 'Material lost',
    format: euro,
    source: 'jobs',
    good: -1,
    value: ({ jobs }) => sum(jobs.map((job) => job.lost)),
    hint: 'Purchase price of the material in failed and cancelled runs.',
  },
  {
    id: 'length',
    label: 'Average length',
    format: hoursText,
    source: 'jobs',
    good: 0,
    value: ({ jobs }) => average(jobs.filter((job) => job.outcome === 'Successful').map((job) => job.hours)),
    hint: 'Of the jobs that succeeded. Failed ones stop early and would make it look shorter.',
  },
  {
    id: 'perhour',
    label: 'Charged per machine hour',
    format: euro,
    source: 'jobs',
    good: 1,
    value: ({ jobs }) => {
      const hours = sum(jobs.map((job) => job.hours));
      return hours ? sum(jobs.map((job) => job.charged)) / hours : 0;
    },
    hint: 'Everything charged, divided by the time the machines ran for it.',
  },
  {
    id: 'people',
    label: 'People with a job',
    format: count,
    source: 'jobs',
    good: 1,
    value: ({ jobs }) => new Set(jobs.map((job) => job.person).filter((person) => person !== null)).size,
    hint: 'Different customers. Each person counts once in every group.',
  },
  {
    id: 'average',
    label: 'Average price',
    format: euro,
    source: 'jobs',
    good: 0,
    value: ({ jobs }) => average(jobs.filter((job) => job.charged > 0).map((job) => job.charged)),
    hint: 'Of the jobs that were charged.',
  },
  {
    id: 'inside',
    label: 'People in the lab',
    format: decimal,
    source: 'days',
    good: 0,
    value: ({ days }) => average(days.flatMap((day) => day.people ?? [])),
    hint: 'Average over the hours the lab was open.',
  },
];
export const measure = (id: string) => MEASURES.find((item) => item.id === id) ?? MEASURES[1];

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export type Dimension = {
  id: string;
  label: string;
  /** A job with several materials stands in each of them. */
  of: (job: Job) => string[];
  ofRun: (run: Run) => string[];
  name: (key: string, data: Dataset) => string;
  order?: string[];
};
const materialsOf = (job: Job | null) => {
  const types = [...new Set(job?.uses.map((use) => use.type) ?? [])];
  return types.length ? types : [''];
};
export const DIMENSIONS: Dimension[] = [
  {
    id: 'machine',
    label: 'Machine',
    of: (job) => [job.machine],
    ofRun: (run) => [run.machine],
    name: (key, data) => data.machine(key)?.name ?? 'Deleted machine',
  },
  {
    id: 'process',
    label: 'Process',
    of: (job) => [job.process],
    ofRun: (run) => [run.process],
    name: (key, data) => data.machines.find((item) => item.process === key)?.processName ?? 'Other',
  },
  {
    id: 'material',
    label: 'Material',
    of: materialsOf,
    ofRun: (run) => materialsOf(run.job),
    name: (key, data) => data.type(key)?.name ?? 'Without material',
  },
  {
    id: 'group',
    label: 'Pricing group',
    of: (job) => [job.group],
    ofRun: (run) => (run.job ? [run.job.group] : []),
    name: (key) => (key === NO_GROUP ? 'No pricing group' : key),
  },
  {
    id: 'outcome',
    label: 'Outcome',
    of: (job) => [job.outcome],
    ofRun: (run) => [run.outcome],
    name: (key) => key,
    order: OUTCOME_ORDER,
  },
  {
    id: 'weekday',
    label: 'Weekday',
    of: (job) => [String(weekdayOf(job.day))],
    ofRun: (run) => [String(weekdayOf(run.day))],
    name: (key) => WEEKDAYS[Number(key)],
    order: ['0', '1', '2', '3', '4', '5', '6'],
  },
];
export const dimension = (id: string) => DIMENSIONS.find((item) => item.id === id) ?? DIMENSIONS[0];

/** The parts of a slice by one dimension, largest first unless the dimension has an order of its own. */
export function split(all: Slice, dim: Dimension, by: Measure) {
  const parts = new Map<string, Slice>();
  const part = (key: string) => {
    const known = parts.get(key);
    if (known) return known;
    const made: Slice = { data: all.data, jobs: [], runs: [], days: [] };
    parts.set(key, made);
    return made;
  };
  if (by.source === 'jobs') {
    for (const job of all.jobs) for (const key of dim.of(job)) part(key).jobs.push(job);
    for (const run of all.runs) for (const key of dim.ofRun(run)) part(key).runs.push(run);
  } else for (const day of all.days) part(String(day.weekday)).days.push(day);
  const rows = [...parts].map(([key, rest]) => ({
    key,
    name: dim.name(key, all.data),
    data: rest,
    value: by.value(rest),
  }));
  const { order } = dim;
  return order
    ? rows.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    : rows.sort((a, b) => b.value - a.value);
}

export type Step = 'day' | 'week' | 'month';
export const stepOf = (range: DateRange): Step => {
  const days = daysBetween(range.from, range.to);
  return days <= 31 ? 'day' : days <= 220 ? 'week' : 'month';
};
const keyOf = (day: string, step: Step) => (step === 'day' ? day : step === 'week' ? weekStart(day) : day.slice(0, 7));
export type Bucket = {
  key: string;
  label: string;
  title: string;
  from: string;
  to: string;
  closed?: string;
  events: string[];
};
export function bucketsOf(range: DateRange, step: Step, data: Dataset): Bucket[] {
  const keys: string[] = [];
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
    const key = keyOf(day, step);
    if (keys[keys.length - 1] !== key) keys.push(key);
  }
  return keys.map((key) => {
    const first = step === 'month' ? `${key}-01` : key;
    const last = step === 'day' ? key : step === 'week' ? addDays(key, 6) : addDays(addMonths(first, 1), -1);
    const breaks = data.breaks.find(
      ({ from, to }) =>
        from <= addDays(first, step === 'week' ? 2 : 0) && to >= (step === 'week' ? addDays(first, 4) : last),
    );
    return {
      key,
      from: first < range.from ? range.from : first,
      to: last > range.to ? range.to : last,
      label: step === 'month' ? monthLabel(key) : dayMonthLabel(first),
      title:
        step === 'month'
          ? monthLabel(key)
          : step === 'week'
            ? `${dayMonthLabel(first)} – ${dayMonthLabel(last)}`
            : `${WEEKDAYS[weekdayOf(key)]}, ${dayMonthLabel(key)}`,
      closed: breaks?.name,
      events: data.events
        .filter(({ day }) => day >= first && day <= last && day >= range.from && day <= range.to)
        .map(({ name }) => name),
    };
  });
}
export function within(all: Slice, bucket: { from: string; to: string }, shift = 0): Slice {
  const during = inside({ from: addDays(bucket.from, -shift), to: addDays(bucket.to, -shift) });
  return { ...all, jobs: all.jobs.filter(during), runs: all.runs.filter(during), days: all.days.filter(during) };
}

/** "+12 %" against the comparison, and whether that is good news. */
export function change(by: Measure, now: number, then: number | null) {
  if (then === null) return null;
  const difference = now - then;
  const points = by.id === 'failure';
  const relative = then ? (difference / Math.abs(then)) * 100 : 0;
  const small = !then ? !difference : points ? Math.abs(difference) < 0.5 : Math.abs(relative) < 1;
  const sign = difference > 0 ? '+' : '−';
  const text = small
    ? 'About the same'
    : points
      ? `${sign}${decimal(Math.abs(difference))} ${decimal(Math.abs(difference)) === '1' ? 'point' : 'points'}`
      : then
        ? `${sign}${count(Math.abs(relative))} %`
        : 'New';
  return {
    text,
    difference,
    tone: small || by.good === 0 ? 'flat' : Math.sign(difference) === by.good ? 'good' : 'bad',
  } as const;
}

/** Share of the open hours the machine was running. Runs of the day before may reach into them, so all runs count. */
export function busyWhileOpen(machine: string, { data, days }: Slice) {
  const open = sum(days.map((day) => day.to - day.from));
  if (!open) return 0;
  const hours = days.map((day) =>
    sum(data.runsOn(day.day).map((run) => (run.machine === machine ? hoursOn(run, day) : 0))),
  );
  return (sum(hours) / open) * 100;
}
/** Of every quarter of an hour the lab was open: how many printers were in use, and how often no usable one was free. */
export function printersAtOnce({ data, days }: Slice) {
  const printers = data.machines.filter((machine) => machine.printer);
  const ids = new Set(printers.map((machine) => machine.id));
  const quarters = printers.map(() => 0).concat(0);
  const full: Record<string, [number, number]> = {};
  let none = 0;
  let total = 0;
  for (const day of days) {
    const start = at(day.day, 0);
    const near = data.runsOn(day.day).filter((run) => ids.has(run.machine));
    const usable = printers.filter((machine) => data.usable(machine, day.day)).length;
    if (!usable) continue;
    for (let time = day.from; time < day.to; time += 0.25) {
      const running = new Set(
        near.filter((run) => run.from <= start + time && run.to > start + time).map((run) => run.machine),
      ).size;
      const key = `${day.weekday}-${Math.floor(time)}`;
      full[key] ??= [0, 0];
      full[key][1] += 1;
      total += 1;
      quarters[running] += 1;
      if (running >= usable) {
        none += 1;
        full[key][0] += 1;
      }
    }
  }
  return {
    running: quarters.map((value) => (total ? (value / total) * 100 : 0)),
    noneFree: total ? (none / total) * 100 : 0,
    hours: none / 4,
    full,
  };
}

/** Average people and staff per weekday and hour, of the days on which people were counted by the hour. */
export function occupancy(days: OpenDay[]) {
  type Cell = { weekday: number; hour: number; people: number[]; staff: number[]; days: string[] };
  const cells = new Map<string, Cell>();
  for (const day of days) {
    day.people?.forEach((people, index) => {
      const hour = day.firstHour + index;
      const key = `${day.weekday}-${hour}`;
      const cell = cells.get(key) ?? { weekday: day.weekday, hour, people: [], staff: [], days: [] };
      cells.set(key, cell);
      cell.people.push(people);
      cell.staff.push(day.staff);
      cell.days.push(day.day);
    });
  }
  return [...cells.values()].map((cell) => ({
    ...cell,
    average: average(cell.people),
    most: Math.max(...cell.people),
    perStaff: sum(cell.staff) ? sum(cell.people) / sum(cell.staff) : 0,
  }));
}

export type Stocked = {
  id: string;
  type: string;
  name: string;
  unit: string;
  stock: number;
  minimum: number;
  perWeek: number;
  weeks: number;
  need: number;
  costs: number;
};
/** How long every article lasts at the pace of the last eight open weeks, and what is missing for the next ten. The shortest first. */
export function stocked(data: Dataset, filter: Filter): Stocked[] {
  return data.articles
    .filter((item) => item.active && among(filter, 'material', [item.type]))
    .map(({ id, type, name, stock, minimum, perWeek, unitCost }) => {
      const need = perWeek ? Math.max(0, Math.ceil(perWeek * 10 + minimum - stock)) : 0;
      const weeks = perWeek ? stock / perWeek : Infinity;
      return { id, type, name, unit: data.unitOf(type), stock, minimum, perWeek, weeks, need, costs: need * unitCost };
    })
    .sort((a, b) => (a.weeks === b.weeks ? a.name.localeCompare(b.name) : a.weeks - b.weeks));
}

export type Finding = {
  id: string;
  tone: 'bad' | 'good' | 'info';
  text: string;
  why: string;
  go: string;
  figure: string;
  pick?: string;
};
/** The rules behind "What stands out": each one compares with what is usual and stays silent below its threshold. */
export function findings(data: Dataset, range: DateRange, filter: Filter, compare: Compare): Finding[] {
  const now = slice(data, range, filter);
  const then = compared(data, range, filter, compare);
  const list: (Finding & { weight: number })[] = [];
  const current = range.to >= addDays(data.today, -8);
  const against = compare === 'year' ? 'a year earlier' : 'the period before';
  for (const machine of data.machines) {
    const jobs = now.jobs.filter((job) => job.machine === machine.id);
    const recent = jobs.filter((job) => job.day >= addDays(range.to, -60));
    const usual = data.jobs.filter((job) => job.machine === machine.id && job.day < addDays(range.to, -60));
    const rate = failedShare(recent);
    const before = failedShare(usual);
    if (recent.length >= 25 && usual.length >= 25 && before > 0 && rate > before * 1.7 && rate > 12) {
      list.push({
        id: `fail-${machine.id}`,
        tone: 'bad',
        weight: rate,
        text: `${machine.name} fails ${decimal(rate / before)} times as often as usual`,
        why: `${count(rate)} % of its jobs in the last 60 days, usually ${count(before)} %.`,
        go: 'jobs',
        figure: 'failure',
        pick: machine.id,
      });
    }
  }
  if (!filter.process?.length && !filter.machine?.length) {
    const cells = occupancy(now.days).filter((cell) => cell.people.length >= 3 && cell.perStaff > 0);
    const fullest = [...cells].sort((a, b) => b.perStaff - a.perStaff)[0];
    if (fullest)
      list.push({
        id: 'full',
        tone: 'info',
        weight: 21,
        text: `${WEEKDAYS[fullest.weekday]} at ${fullest.hour}:00 is the fullest hour`,
        why: `${count(fullest.average)} people on average, that is ${count(fullest.perStaff)} for each person on shift.`,
        go: 'visitors',
        figure: 'shift',
        pick: `${fullest.weekday}-${fullest.hour}`,
      });
    const printers = printersAtOnce(now);
    const earlier = then && printersAtOnce(then);
    if (printers.noneFree > 8)
      list.push({
        id: 'printers',
        tone: 'info',
        weight: 20,
        text: `No printer was free ${count(printers.noneFree)} % of the time the lab was open`,
        why: `That is ${count(printers.hours)} hours.${earlier ? ` ${against[0].toUpperCase()}${against.slice(1)} it was ${count(earlier.noneFree)} %.` : ''}`,
        go: 'machines',
        figure: 'free',
      });
  }
  // What is in stock today says nothing about a period that is over.
  const short = current ? stocked(data, filter).filter((item) => item.weeks < 3) : [];
  if (short.length)
    list.push({
      id: 'stock',
      tone: 'bad',
      weight: 20,
      text:
        short.length === 1
          ? `${short[0].name} lasts ${short[0].weeks < 1.5 ? 'about one more week' : `about ${count(short[0].weeks)} more weeks`}`
          : `${short.length} articles last less than 3 weeks`,
      why:
        short.length === 1
          ? `${count(short[0].stock)} ${short[0].unit} in stock.`
          : `The shortest: ${short
              .slice(0, 3)
              .map((item) => item.name)
              .join('; ')}.`,
      go: 'material',
      figure: 'stock',
      pick: short[0].id,
    });
  if (then) {
    for (const machine of data.machines) {
      const a = now.jobs.filter((job) => job.machine === machine.id).length;
      const b = then.jobs.filter((job) => job.machine === machine.id).length;
      if (b >= 15 && a > b * 1.5)
        list.push({
          id: `grow-${machine.id}`,
          tone: 'good',
          weight: 12,
          text: `${machine.name} is used much more`,
          why: `${jobsText(a)}, ${count(b)} ${against}.`,
          go: 'machines',
          figure: 'hours',
          pick: machine.id,
        });
    }
  }
  const open = now.jobs.filter((job) => job.billing === 'unordered' && job.day < addDays(data.today, -13));
  const amount = sum(open.map((job) => job.charged));
  if (amount > 30)
    list.push({
      id: 'unbilled',
      tone: 'bad',
      weight: 14,
      text: `${euro(amount)} from finished jobs is not on any order`,
      why: `${jobsText(open.length)}, all older than two weeks.`,
      go: 'money',
      figure: 'open',
    });
  return list.sort((a, b) => b.weight - a.weight);
}

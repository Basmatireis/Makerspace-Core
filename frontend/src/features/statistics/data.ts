// What the pages calculate with: the rows of the server, linked to each other and indexed by day.
import type { StatisticsActivity } from '../../api/generated/models';
import { addDays } from './period';

export type Machine = {
  id: string;
  name: string;
  process: string;
  processName: string;
  printer: boolean;
  retired: boolean;
  since: string;
};
export type MaterialType = { id: string; name: string; unit: string };
export type Article = {
  id: string;
  type: string;
  variant: string | null;
  name: string;
  stock: number;
  minimum: number;
  perWeek: number;
  unitCost: number;
  active: boolean;
};
export type Outcome = 'Successful' | 'Partial failure' | 'Failed' | 'Cancelled' | 'Not recorded';
/** Material of one article in one job. `charge` is its part of the price the customer pays. */
export type Use = {
  job: Job;
  day: string;
  article: string;
  type: string;
  amount: number;
  cost: number;
  lost: number;
  lostCost: number;
  charge: number;
};
export type Job = {
  /** The reference people know it by. */
  id: string;
  day: string;
  start: number;
  hours: number;
  machine: string;
  process: string;
  group: string;
  outcome: Outcome;
  /** A number for one customer, never who it is. */
  person: number | null;
  charged: number;
  list: number;
  billing: 'nothing_due' | 'unordered' | 'awaiting_payment' | 'settled';
  uses: Use[];
  runs: Run[];
  cost: number;
  lost: number;
  /** How much of the price was machine time. */
  time: number;
};
export type Run = {
  id: string;
  /** None for a recorded run that belongs to no job. */
  job: Job | null;
  machine: string;
  process: string;
  day: string;
  start: number;
  hours: number;
  outcome: Outcome;
  /** Hours since 1970, as a clock on the wall counts them. */
  from: number;
  to: number;
};
export type OpenDay = {
  day: string;
  weekday: number;
  from: number;
  to: number;
  visitors: number;
  /** The hour the first number of `people` stands for. */
  firstHour: number;
  /** People in the lab in each hour; null for days from before they were counted by the hour. */
  people: number[] | null;
  staff: number;
};
export type Sale = { day: string; article: string | null; amount: number; charged: number; cost: number };
export type Purchase = {
  day: string;
  kind: 'Stock' | 'Working groups';
  article: string | null;
  what: string;
  from: string;
  amount: number;
};
export type Outage = { from: string; to: string; why: string };

const UNITS: Record<string, string> = { piece: 'pcs', cm2: 'cm²', m2: 'm²' };
export const NO_GROUP = '';
const OUTCOMES: Record<string, Outcome> = {
  successful: 'Successful',
  partial_failure: 'Partial failure',
  failed: 'Failed',
  cancelled: 'Cancelled',
  unknown: 'Not recorded',
};
export const OUTCOME_ORDER = Object.values(OUTCOMES);
export const at = (day: string, hour: number) => Date.parse(`${day}T00:00:00Z`) / 3_600_000 + hour;
export const weekdayOf = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
const sumOf = (values: number[]) => values.reduce((total, value) => total + value, 0);
/** How long a run lies inside the opening hours of a day. */
export const hoursOn = (run: Run, open: OpenDay) =>
  Math.max(0, Math.min(run.to, at(open.day, open.to)) - Math.max(run.from, at(open.day, open.from)));
/** Every day a run touches; what ends at midnight does not reach the next day. */
export function daysOf(run: Run): string[] {
  const days = [run.day];
  while (at(run.day, days.length * 24) < run.to) days.push(addDays(run.day, days.length));
  return days;
}

export function makeDataset(activity: StatisticsActivity, today: string) {
  const machines: Machine[] = activity.machines
    .map(({ processId, ...machine }) => ({ ...machine, process: processId }))
    // Machines of one kind stand together, 3D printers first.
    .sort(
      (a, b) =>
        Number(b.printer) - Number(a.printer) ||
        a.processName.localeCompare(b.processName) ||
        a.name.localeCompare(b.name, 'en', { numeric: true }),
    );
  const machine = new Map(machines.map((item) => [item.id, item]));
  const types: MaterialType[] = activity.materialTypes.map(({ id, name, unit }) => ({
    id,
    name,
    unit: UNITS[unit] ?? unit,
  }));
  const type = new Map(types.map((item) => [item.id, item]));
  const articles: Article[] = activity.articles.map((item) => ({
    id: item.id,
    type: item.typeId,
    variant: item.variant,
    name: item.name,
    stock: Math.max(0, item.stock),
    minimum: item.minimum ?? 0,
    perWeek: item.usedPerWeek,
    unitCost: item.unitCost,
    active: item.active,
  }));
  const article = new Map(articles.map((item) => [item.id, item]));

  const jobs = activity.jobs.map((item): Job => {
    const listed = sumOf(item.materials.map((use) => use.charge));
    // The price of the job is shared out the way its parts make up the calculated price.
    const factor = item.charged / Math.max(item.listPrice, listed, 1e-9);
    const job: Job = {
      id: item.reference,
      day: item.day,
      start: item.start,
      hours: item.hours,
      machine: item.machineId,
      process: machine.get(item.machineId)?.process ?? '',
      group: item.pricingGroup ?? NO_GROUP,
      outcome: OUTCOMES[item.outcome],
      person: item.customer,
      charged: item.charged,
      list: item.listPrice,
      billing: item.billing,
      uses: [],
      runs: [],
      cost: sumOf(item.materials.map((use) => use.cost)),
      lost: sumOf(item.materials.map((use) => use.lostCost)),
      time: item.charged - listed * factor,
    };
    job.uses = item.materials.map((use) => ({
      job,
      day: item.day,
      article: use.articleId,
      type: article.get(use.articleId)?.type ?? '',
      amount: use.quantity,
      cost: use.cost,
      lost: use.lost,
      lostCost: use.lostCost,
      charge: use.charge * factor,
    }));
    return job;
  });
  const runs = activity.runs.map((item, index): Run => {
    const from = at(item.day, item.start);
    const job = item.job === null ? null : (jobs[item.job] ?? null);
    const run: Run = {
      id: String(index),
      job,
      machine: item.machineId,
      process: machine.get(item.machineId)?.process ?? '',
      day: item.day,
      start: item.start,
      hours: item.hours,
      outcome: OUTCOMES[item.outcome],
      from,
      to: from + item.hours,
    };
    job?.runs.push(run);
    return run;
  });
  const openDays = activity.openDays.map((item): OpenDay => ({
    day: item.day,
    weekday: weekdayOf(item.day),
    from: item.from,
    to: item.to,
    firstHour: Math.floor(item.from),
    visitors: item.visits ?? 0,
    people: item.people?.length ? item.people : null,
    staff: item.staff,
  }));

  const runsByDay = new Map<string, Run[]>();
  for (const run of runs) {
    for (const day of daysOf(run)) {
      const list = runsByDay.get(day);
      if (list) list.push(run);
      else runsByDay.set(day, [run]);
    }
  }
  const openByDay = new Map(openDays.map((item) => [item.day, item]));
  const ran = new Map<string, { first: string; last: string }>();
  for (const { machine: id, day } of runs) {
    const known = ran.get(id);
    ran.set(id, {
      first: known && known.first < day ? known.first : day,
      last: known && known.last > day ? known.last : day,
    });
  }
  const outages = new Map<string, Outage[]>();
  for (const item of activity.outages) {
    const list = outages.get(item.machineId) ?? [];
    list.push({
      from: item.from,
      to: item.to,
      why: item.note || (item.maintenance ? 'Maintenance' : 'Out of order'),
    });
    outages.set(item.machineId, list);
  }
  const outagesOf = (id: string) => outages.get(id) ?? [];

  return {
    today,
    firstDay: activity.firstDay,
    machines,
    types,
    articles,
    jobs,
    runs,
    openDays,
    sales: activity.sales.map((item): Sale => ({
      day: item.day,
      article: item.articleId,
      amount: item.quantity,
      charged: item.charged,
      cost: item.cost,
    })),
    purchases: activity.purchases.map((item): Purchase => ({
      day: item.day,
      kind: item.kind === 'inventory' ? 'Stock' : 'Working groups',
      article: item.articleId,
      what: item.what ?? article.get(item.articleId ?? '')?.name ?? 'Purchase',
      from: item.from ?? (item.kind === 'inventory' ? '' : 'Shared budget'),
      amount: item.amount,
    })),
    breaks: activity.breaks,
    events: activity.events,
    groups: [...new Set(jobs.map((job) => job.group))].filter(Boolean).sort((a, b) => a.localeCompare(b)),
    machine: (id: string) => machine.get(id),
    type: (id: string) => type.get(id),
    article: (id: string) => article.get(id),
    unitOf: (typeId: string) => type.get(typeId)?.unit ?? 'pcs',
    openOn: (day: string) => openByDay.get(day),
    /** Runs that touch the day, also those started before it. */
    runsOn: (day: string) => runsByDay.get(day) ?? [],
    outagesOf,
    /** Whether the machine was there and worked. It may have run before it was entered; a retired one counts until its last run. */
    usable: (item: Machine, day: string) =>
      (item.since <= day || (ran.get(item.id)?.first ?? '9999') <= day) &&
      (!item.retired || (ran.get(item.id)?.last ?? '') >= day) &&
      !outagesOf(item.id).some(({ from, to }) => day >= from && day <= to),
  };
}
export type Dataset = ReturnType<typeof makeDataset>;

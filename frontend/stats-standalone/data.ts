// PROTOTYPE: two years of invented activity of one makerspace. Every figure on every page is calculated from these rows, so
// periods, filters, comparisons and own questions really work. Seeded, so everybody sees the same numbers.
import { addDays } from '../src/features/machinelogbook/statistics/period';

export const TODAY = '2026-12-25';
export const FIRST_DAY = '2024-10-01';

let seed = 20261225;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const poisson = (mean: number) => {
  const limit = Math.exp(-mean);
  let count = 0;
  for (let p = random(); p > limit; p *= random()) count += 1;
  return count;
};
const pick = <T,>(items: readonly (readonly [T, number])[]): T => {
  let left = random() * items.reduce((total, [, weight]) => total + weight, 0);
  for (const [item, weight] of items) if ((left -= weight) <= 0) return item;
  return items[items.length - 1][0];
};

export type Machine = { id: string; name: string; process: string; printer?: boolean; demand: number; hours: number; since?: string; fail: number };
export const MACHINES: Machine[] = [
  { id: 'x1c-01', name: 'Bambulab X1C 01', process: '3D printing', printer: true, demand: 26, hours: 3.4, fail: 0.07 },
  { id: 'x1c-02', name: 'Bambulab X1C 02', process: '3D printing', printer: true, demand: 26, hours: 3.4, fail: 0.07 },
  { id: 'h2d', name: 'Bambulab H2D', process: '3D printing', printer: true, demand: 18, hours: 5.2, since: '2025-10-06', fail: 0.06 },
  { id: 'prusa', name: 'Prusa Core One', process: '3D printing', printer: true, demand: 11, hours: 2.8, fail: 0.09 },
  { id: 'laser', name: 'Muse A3 Lasercutter', process: 'Laser cutting', demand: 17, hours: 0.6, fail: 0.05 },
  { id: 'vinyl', name: 'Vinylcutter', process: 'Vinyl cutting', demand: 8, hours: 0.4, fail: 0.06 },
  { id: 'embroidery', name: 'Brother Entrepreneur Pro X', process: 'Embroidery', demand: 5, hours: 0.9, since: '2025-03-10', fail: 0.1 },
  { id: 'uv', name: 'Eufymake UV', process: 'UV printing', demand: 4, hours: 0.8, since: '2026-03-02', fail: 0.14 },
  { id: 'mill', name: 'Minimill', process: 'Metalwork', demand: 2, hours: 1.6, fail: 0.05 },
];

export type Material = { id: string; name: string; unit: string; cost: number; price: number; stock: number; minimum: number };
export const MATERIALS: Material[] = [
  { id: 'pla', name: 'PLA', unit: 'g', cost: 0.021, price: 0.035, stock: 4200, minimum: 3000 },
  { id: 'petg', name: 'PETG', unit: 'g', cost: 0.022, price: 0.038, stock: 9800, minimum: 2000 },
  { id: 'abs', name: 'ABS', unit: 'g', cost: 0.026, price: 0.042, stock: 5100, minimum: 1000 },
  { id: 'tpu', name: 'TPU', unit: 'g', cost: 0.034, price: 0.055, stock: 1450, minimum: 500 },
  { id: 'plywood', name: 'Plywood 3 mm', unit: 'sheets', cost: 2.4, price: 3.5, stock: 21, minimum: 10 },
  { id: 'acrylic', name: 'Acrylic 3 mm', unit: 'sheets', cost: 6.1, price: 6.5, stock: 6, minimum: 5 },
  { id: 'vinyl', name: 'Vinyl foil', unit: 'm', cost: 1.9, price: 3.5, stock: 24, minimum: 5 },
  { id: 'yarn', name: 'Yarn', unit: 'm', cost: 0.004, price: 0.008, stock: 21000, minimum: 4000 },
];
export const GROUPS = ['Students', 'HTU groups', 'University staff', 'External'] as const;
export const OUTCOMES = ['Successful', 'Failed', 'Cancelled'] as const;

export type Job = {
  no: number; day: string; start: number; hours: number; machine: string; process: string; material: string; amount: number;
  cost: number; list: number; charged: number; group: string; outcome: (typeof OUTCOMES)[number]; reason: string; person: number;
  billed: boolean; paid: boolean;
};
/** One hour in the lab on one open day: how many people were there. No names, no single visits. */
export type OpenDay = { day: string; weekday: number; from: number; to: number; visitors: number; people: number[]; staff: number };

/** Without open days. From Open days → Breaks. */
export const BREAKS = [
  ['2024-12-20', '2025-01-06', 'Christmas break'], ['2025-02-01', '2025-02-28', 'Semester break'], ['2025-04-14', '2025-04-26', 'Easter break'], ['2025-07-19', '2025-09-14', 'Summer break'],
  ['2025-12-20', '2026-01-06', 'Christmas break'], ['2026-02-01', '2026-02-28', 'Semester break'], ['2026-03-30', '2026-04-11', 'Easter break'], ['2026-07-18', '2026-09-13', 'Summer break'],
  ['2026-12-21', '2027-01-06', 'Christmas break'],
] as const;
export const EVENTS = [
  ['2025-10-09', 'Freshers’ day'], ['2025-11-27', 'Laser workshop'], ['2026-03-12', 'Open house'], ['2026-05-21', '3D printing basics'],
  ['2026-10-08', 'Freshers’ day'], ['2026-11-11', 'Repair café'], ['2026-12-03', 'Christmas making'],
] as const;
/** When a machine was out of order or in maintenance. */
export const OUTAGES: Record<string, [string, string, string][]> = {
  laser: [['2026-12-14', TODAY, 'Exhaust fan does not start'], ['2025-11-10', '2025-11-14', 'Lens cracked']],
  'x1c-02': [['2026-11-23', '2026-11-26', 'AMS jammed'], ['2026-05-04', '2026-05-07', 'Hotend replaced']],
  uv: [['2026-10-19', '2026-10-30', 'Print head cleaning'], ['2026-12-17', '2026-12-18', 'Print head cleaning']],
  h2d: [['2026-06-15', '2026-06-19', 'Firmware']],
};
export const isOut = (machine: string, day: string) => (OUTAGES[machine] ?? []).some(([from, to]) => day >= from && day <= to);

export const weekdayOf = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
export const inBreak = (day: string) => BREAKS.find(([from, to]) => day >= from && day <= to)?.[2];

const SLOTS: Record<number, [number, number, number]> = { 0: [14, 19, 15], 2: [15, 20, 34], 3: [14, 19, 21], 4: [12, 16, 7] };
const REASONS: Record<string, [string, number][]> = {
  '3D printing': [['Came off the plate', 34], ['Filament ran out', 20], ['Spaghetti', 24], ['Nozzle clogged', 13], ['AMS jam', 9]],
  'Laser cutting': [['Not cut through', 70], ['Wrong material setting', 30]],
};
const MATERIAL_OF: Record<string, [string, number][]> = {
  '3D printing': [['pla', 64], ['petg', 22], ['abs', 8], ['tpu', 6]],
  'Laser cutting': [['plywood', 72], ['acrylic', 28]],
  'Vinyl cutting': [['vinyl', 1]],
  Embroidery: [['yarn', 1]],
};

/** How busy the lab is: fuller at the start of a semester and before Christmas, more every year. */
const season = (day: string) => {
  const month = Number(day.slice(5, 7));
  const base = [0, 0.95, 0.4, 1.05, 1, 1.1, 1.05, 0.55, 0.3, 0.55, 1.2, 1.15, 1.1][month];
  const years = (Date.parse(day) - Date.parse(FIRST_DAY)) / 31_557_600_000;
  return base * (0.72 + years * 0.17);
};

export const JOBS: Job[] = [];
export const OPEN_DAYS: OpenDay[] = [];
const freeAt: Record<string, number> = {};
const absolute = (day: string, hour: number) => Date.parse(`${day}T00:00:00Z`) / 3_600_000 + hour;
let number = 0;
for (let day = FIRST_DAY; day < TODAY; day = addDays(day, 1)) {
  const weekday = weekdayOf(day);
  const slot = SLOTS[weekday];
  if (!slot || inBreak(day)) continue;
  const [from, to, usual] = slot;
  const event = EVENTS.some(([at]) => at === day);
  const visitors = poisson(usual * season(day) * (event ? 1.7 : 1));
  const people = Array.from({ length: to - from }, () => 0);
  for (let visitor = 0; visitor < visitors; visitor += 1) {
    const arrives = Math.min(people.length - 1, Math.max(0, Math.round(people.length * 0.38 + normal() * 1.25)));
    const stays = Math.max(1, Math.round(1.7 + normal() * 0.9));
    for (let hour = arrives; hour < Math.min(people.length, arrives + stays); hour += 1) people[hour] += 1;
  }
  OPEN_DAYS.push({ day, weekday, from, to, visitors, people, staff: weekday === 4 ? 2 : random() < 0.25 ? 2 : 3 });
  const usable = MACHINES.filter((machine) => (!machine.since || machine.since <= day) && !isOut(machine.id, day));
  const wanted = poisson(visitors * 0.6);
  const starts = Array.from({ length: wanted }, () => from + Math.min(to - from - 0.2, Math.max(0, (to - from) * 0.42 + normal() * 1.4))).sort((a, b) => a - b);
  for (const start of starts) {
    const newer = Math.max(0, (Date.parse(day) - Date.parse('2025-10-01')) / 31_557_600_000);
    const machine = pick(usable.map((item) => [item, item.id === 'embroidery' ? item.demand * (1 + newer * 1.3) : item.demand] as const));
    const taken = (item: Machine) => (freeAt[item.id] ?? 0) > absolute(day, start);
    // Somebody whose machine is taken uses another printer, or comes back another day.
    const used = !taken(machine) ? machine : machine.printer ? usable.find((item) => item.printer && !taken(item)) : undefined;
    if (!used) continue;
    const material = pick(MATERIAL_OF[used.process] ?? [['', 1]] as [string, number][]);
    const jammed = used.id === 'x1c-02' && day >= '2026-10-26';
    const failed = random() < (jammed ? 0.27 : used.fail);
    const planned = Math.max(0.1, used.hours * Math.exp(normal() * 0.75 - 0.25));
    const hours = Math.round((failed ? planned * (0.2 + random() * 0.6) : planned) * 100) / 100;
    freeAt[used.id] = absolute(day, start) + hours;
    const amount = !material ? 0 : used.printer ? Math.max(3, hours * 19 * Math.exp(normal() * 0.35)) : material === 'yarn' ? 180 * hours * 2 : Math.max(0.2, Math.round((0.5 + random() * 1.8) * 10) / 10);
    const info = MATERIALS.find((item) => item.id === material);
    const group = pick([['Students', 64], ['HTU groups', 17], ['University staff', 11], ['External', 8]] as const);
    const factor = { Students: 1, 'HTU groups': 1, 'University staff': 1.25, External: 1.8 }[group];
    const list = (amount * (info?.price ?? 0) + hours * (used.printer ? 0.25 : 2.2)) * factor;
    const discount = group === 'HTU groups' ? 0.5 : random() < 0.05 ? 0.3 : 0;
    const outcome = failed ? 'Failed' : random() < 0.025 ? 'Cancelled' : 'Successful';
    const age = (Date.parse(TODAY) - Date.parse(day)) / 86_400_000;
    const billed = outcome !== 'Successful' || random() > (age < 14 ? 0.35 : age < 60 ? 0.05 : 0.004);
    number += 1;
    JOBS.push({
      no: number, day, start: Math.floor(start * 60) / 60, hours, machine: used.id, process: used.process, material, amount,
      cost: amount * (info?.cost ?? 0), list, charged: outcome === 'Successful' ? list * (1 - discount) : 0,
      group, outcome, reason: failed ? (jammed && random() < 0.72 ? 'AMS jam' : pick(REASONS[used.process] ?? [['Other', 1]] as [string, number][])) : '',
      person: Math.floor(random() ** 1.7 * 420) + Math.floor((Date.parse(day) - Date.parse(FIRST_DAY)) / 86_400_000 / 3),
      billed, paid: billed && random() > (age < 30 ? 0.12 : 0.01),
    });
  }
}

/** People who may use a machine after its training. `people` is a number, never a list of names. */
export const TRAININGS = [
  { name: '3D printer', process: '3D printing', before: 212, perMonth: 14 }, { name: 'Laser cutter', process: 'Laser cutting', before: 96, perMonth: 7 },
  { name: 'Vinyl cutter', process: 'Vinyl cutting', before: 41, perMonth: 3 }, { name: 'Embroidery machine', process: 'Embroidery', before: 18, perMonth: 3 },
  { name: 'UV printer', process: 'UV printing', before: 9, perMonth: 2 }, { name: 'Minimill', process: 'Metalwork', before: 22, perMonth: 1 },
];

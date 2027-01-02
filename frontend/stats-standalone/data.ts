// PROTOTYPE: two years of invented activity of one makerspace. Every figure on every page is calculated from these rows, so
// periods, filters, comparisons and own questions really work. Seeded, so everybody sees the same numbers.
import { addDays } from '../src/features/machinelogbook/statistics/period';

export const TODAY = '2027-01-02';
export const FIRST_DAY = '2024-10-01';

const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const random = dice(20261225);
/** A second one for what came later, so the older rows keep their numbers. */
const again = dice(20270102);
const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const poisson = (mean: number, random_ = random) => {
  const limit = Math.exp(-mean);
  let count = 0;
  for (let p = random_(); p > limit; p *= random_()) count += 1;
  return count;
};
const pick = <T,>(items: readonly (readonly [T, number])[], random_ = random): T => {
  let left = random_() * items.reduce((total, [, weight]) => total + weight, 0);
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

export type Material = { id: string; name: string; unit: string; cost: number; price: number };
export const MATERIALS: Material[] = [
  { id: 'pla', name: 'PLA', unit: 'g', cost: 0.021, price: 0.035 },
  { id: 'petg', name: 'PETG', unit: 'g', cost: 0.022, price: 0.038 },
  { id: 'abs', name: 'ABS', unit: 'g', cost: 0.026, price: 0.042 },
  { id: 'tpu', name: 'TPU', unit: 'g', cost: 0.034, price: 0.055 },
  { id: 'plywood', name: 'Plywood 3 mm', unit: 'sheets', cost: 2.4, price: 3.5 },
  { id: 'acrylic', name: 'Acrylic 3 mm', unit: 'sheets', cost: 6.1, price: 6.5 },
  { id: 'vinyl', name: 'Vinyl foil', unit: 'm', cost: 1.9, price: 3.5 },
  { id: 'yarn', name: 'Yarn', unit: 'm', cost: 0.004, price: 0.008 },
];
/** The draft can also be looked at with an inventory many times as large ("Was sich ändert"). */
export const MANY_KEY = 'statistics-prototype-many';
export const MANY = (() => { try { return localStorage.getItem(MANY_KEY) === '1'; } catch { return false; } })();
type Extra = [process: string, names: string, unit: string, cost: number, price: number, share: number, variants: string, articles: string];
const COLOURS = 'Black|White|Grey|Red|Blue|Green|Yellow|Orange|Purple|Pink|Brown|Turquoise'; const SIZES = '600 × 300|800 × 600|A3|A4';
const EXTRA: Extra[] = MANY ? [
  ['3D printing', 'PLA-CF|PLA Wood|PLA Marble|PLA Glow|PLA Galaxy|PLA Tough|PETG-CF|PETG Recycled|ASA|PC|PA6-CF|PA12|PVA Support|TPU 85A|HIPS', 'g', 0.029, 0.048, 2.2, 'Basic|Refill', COLOURS],
  ['Laser cutting', 'Plywood 4 mm|Plywood 6 mm|Plywood 8 mm|MDF 3 mm|MDF 6 mm|Acrylic 2 mm|Acrylic 5 mm|Acrylic 8 mm|Cardboard|Leather|Felt|Cork', 'sheets', 3.4, 5, 7, 'Standard|Offcut', SIZES],
  ['Vinyl cutting', 'Textile foil|Transfer foil|Reflective foil|Window foil|Magnetic foil', 'm', 2.3, 4, 0.3, 'Matte|Glossy', COLOURS],
  ['Embroidery', 'Metallic yarn|Cotton yarn|Glow yarn', 'm', 0.006, 0.011, 0.3, 'No. 40', COLOURS],
  ['Metalwork', 'Aluminium 2 mm|Aluminium 5 mm|Brass 2 mm|Steel 1 mm', 'sheets', 7.5, 11, 1, 'Plate', SIZES],
] : [];
const idOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
for (const [, names, unit, cost, price] of EXTRA) for (const [index, name] of names.split('|').entries()) MATERIALS.push({ id: idOf(name), name, unit, cost: cost * (1 + index * 0.06), price: price * (1 + index * 0.06) });
export const GROUPS = ['Students', 'HTU groups', 'University staff', 'External'] as const;
export const OUTCOMES = ['Successful', 'Failed', 'Cancelled'] as const;

export type Job = {
  no: number; day: string; start: number; hours: number; machine: string; process: string; material: string; amount: number;
  cost: number; list: number; charged: number; group: string; outcome: (typeof OUTCOMES)[number]; reason: string; person: number;
  billed: boolean; paid: boolean;
  /** The article the material came from, and how much of the price was machine time. */
  article: string; time: number;
};
/** One hour in the lab on one open day: how many people were there. No names, no single visits. */
export type OpenDay = { day: string; weekday: number; from: number; to: number; visitors: number; people: number[]; staff: number };

/** Without open days. From Open days → Breaks. */
export const BREAKS = [
  ['2024-12-20', '2025-01-06', 'Christmas break'], ['2025-02-01', '2025-02-28', 'Semester break'], ['2025-04-14', '2025-04-26', 'Easter break'], ['2025-07-19', '2025-09-14', 'Summer break'],
  ['2025-12-20', '2026-01-06', 'Christmas break'], ['2026-02-01', '2026-02-28', 'Semester break'], ['2026-03-30', '2026-04-11', 'Easter break'], ['2026-07-18', '2026-09-13', 'Summer break'],
  ['2026-12-19', '2027-01-06', 'Christmas break'],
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
for (const [process, names, , , , share] of EXTRA) MATERIAL_OF[process] = [...(MATERIAL_OF[process] ?? []), ...names.split('|').map((name, index): [string, number] => [idOf(name), share / (1 + index * 0.15)])];

const isYarn = (material: string) => MATERIALS.find((item) => item.id === material)?.name.toLowerCase().endsWith('yarn');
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
    const amount = !material ? 0 : used.printer ? Math.max(3, hours * 19 * Math.exp(normal() * 0.35)) : isYarn(material) ? 180 * hours * 2 : Math.max(0.2, Math.round((0.5 + random() * 1.8) * 10) / 10);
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
      billed, paid: billed && random() > (age < 30 ? 0.12 : 0.01), article: '', time: 0,
    });
  }
}

/** The inventory: a type has variants, a variant has articles. Parts are sold as they are. */
export type Article = { id: string; type: string; variant: string; name: string; share: number; price?: number; cost?: number };
export const PART_TYPES = [{ id: 'tube', name: 'Bike tubes' }, { id: 'small', name: 'Small parts' }, { id: 'blank', name: 'Textile blanks' }];
export const ARTICLES: Article[] = ([
  ['pla', 'Basic', 'Black', 28], ['pla', 'Basic', 'White', 22], ['pla', 'Basic', 'Red', 10], ['pla', 'Matte', 'Charcoal', 16], ['pla', 'Matte', 'Ivory White', 10], ['pla', 'Silk', 'Gold', 6], ['pla', 'Recycled', 'Grey', 8],
  ['petg', 'HF', 'Black', 50], ['petg', 'HF', 'White', 30], ['petg', 'Translucent', 'Clear', 20], ['abs', 'Basic', 'Black', 70], ['abs', 'Basic', 'White', 30], ['tpu', '95A', 'Black', 1],
  ['plywood', 'Birch', '600 × 300', 60], ['plywood', 'Poplar', '600 × 300', 40], ['acrylic', 'Cast', 'Clear', 65], ['acrylic', 'Cast', 'Black', 35],
  ['vinyl', 'Adhesive', 'Black', 40], ['vinyl', 'Adhesive', 'White', 25], ['vinyl', 'Textile', 'Black', 35], ['yarn', 'Polyester', 'Mixed colours', 1],
  ['tube', '28 inch', 'Road valve', 5, 5, 3.1], ['tube', '28 inch', 'Car valve', 4, 5, 3.0], ['tube', '26 inch', 'Car valve', 2, 4, 2.6], ['small', 'Heat-set insert', 'M3', 7, 0.15, 0.07], ['small', 'Magnet', '10 × 2 mm', 5, 0.5, 0.21], ['blank', 'T-shirt', 'White', 2, 7, 4.2],
] as [string, string, string, number, number?, number?][]).map(([type, variant, name, share, price, cost]) => ({ id: `${type}/${variant}/${name}`, type, variant, name, share, price, cost }));
for (const [, names, , , , , variants, articles] of EXTRA) for (const type of names.split('|').map(idOf)) for (const [at, variant] of variants.split('|').entries()) for (const [index, name] of articles.split('|').entries()) ARTICLES.push({ id: `${type}/${variant}/${name}`, type, variant, name, share: 10 / (1 + index) / (1 + at * 2) });
const ofType = (type: string) => ARTICLES.filter((item) => item.type === type).map((item) => [item, item.share] as const);

// Some of the team also work on days without an open day, mostly long prints.
for (let day = FIRST_DAY; day < TODAY; day = addDays(day, 1)) {
  if (OPEN_DAYS.some((open) => open.day === day)) continue;
  for (let times = poisson(inBreak(day) ? 0.35 : 0.8, again); times > 0; times -= 1) {
    const machine = pick(MACHINES.filter((item) => item.process !== 'Metalwork' && (!item.since || item.since <= day) && !isOut(item.id, day)).map((item) => [item, item.printer ? 5 : 1] as const), again);
    const start = 9 + again() * 11; const hours = Math.round(machine.hours * (0.6 + again() * 2) * 100) / 100;
    const from = absolute(day, start);
    if (JOBS.some((job) => job.machine === machine.id && job.day >= addDays(day, -2) && job.day <= addDays(day, 2) && absolute(job.day, job.start) < from + hours && absolute(job.day, job.start) + job.hours > from)) continue;
    const material = pick(MATERIAL_OF[machine.process] ?? [['', 1]] as [string, number][], again); const info = MATERIALS.find((item) => item.id === material);
    const amount = !material ? 0 : machine.printer ? hours * 19 : isYarn(material) ? 360 * hours : 1; const failed = again() < machine.fail;
    const list = amount * (info?.price ?? 0) + hours * (machine.printer ? 0.25 : 2.2);
    JOBS.push({ no: 0, day, start: Math.floor(start * 60) / 60, hours: failed ? hours / 2 : hours, machine: machine.id, process: machine.process, material, amount: failed ? amount / 2 : amount, cost: (failed ? amount / 2 : amount) * (info?.cost ?? 0), list, charged: failed ? 0 : list * 0.5, group: 'HTU groups', outcome: failed ? 'Failed' : 'Successful', reason: failed ? pick(REASONS[machine.process] ?? [['Other', 1]] as [string, number][], again) : '', person: 900 + Math.floor(again() * 14), billed: true, paid: true, article: '', time: 0 });
  }
}
JOBS.sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);
JOBS.forEach((job, index) => {
  job.no = index + 1; job.reason = ''; // Core keeps no reason, so none is shown.
  if (job.material) job.article = pick(ofType(job.material), again).id;
  const time = job.hours * (MACHINES.find((item) => item.id === job.machine)!.printer ? 0.25 : 2.2); const material = job.amount * (MATERIALS.find((item) => item.id === job.material)?.price ?? 0);
  job.time = job.charged * (time / (time + material || 1));
});

/** Articles sold without a job, from the orders. */
export type Sale = { day: string; article: string; amount: number; charged: number; cost: number };
export const SALES: Sale[] = OPEN_DAYS.flatMap(({ day, visitors }) => Array.from({ length: poisson(visitors / 22, again) }, () => { const item = pick(ARTICLES.filter((entry) => entry.price).map((entry) => [entry, entry.share] as const), again); const amount = item.type === 'small' ? 4 + Math.floor(again() * 16) : 1; return { day, article: item.id, amount, charged: amount * item.price!, cost: amount * item.cost! }; }));

/** What is there of every article and its minimum, both as Core keeps them: per article, not per material. */
export const STOCK = new Map(ARTICLES.map((item, index) => {
  const since = '2026-10-26'; const unit = MATERIALS.find((entry) => entry.id === item.type)?.unit ?? 'pcs'; const step = unit === 'g' ? 50 : isYarn(item.type) ? 500 : 1;
  const used = JOBS.reduce((total, job) => total + (job.article === item.id && job.day >= since ? job.amount : 0), 0) + SALES.reduce((total, sale) => total + (sale.article === item.id && sale.day >= since ? sale.amount : 0), 0);
  const perWeek = used / 8; const weeks = [9, 3.2, 17, 34, 6.5, 13, 22, 2.1, 12, 40, 7.5, 28, 15, 5, 48, 19][(index * 7) % 16]; const round = (value: number) => Math.max(step, Math.round(value / step) * step);
  return [item.id, { stock: round(perWeek ? perWeek * weeks : step * 6), minimum: round(perWeek * 2), perWeek, unit }] as const;
}));

/** What was bought: articles for the stock, and the purchases of the working groups. */
export type Purchase = { day: string; kind: 'Stock' | 'Working groups'; article?: string; what: string; from: string; amount: number };
export const PURCHASES: Purchase[] = ARTICLES.flatMap((item) => {
  const info = MATERIALS.find((entry) => entry.id === item.type); const cost = item.cost ?? info!.cost;
  const pack = info?.unit === 'g' ? 2000 : item.type === 'yarn' ? 15000 : item.type === 'small' ? 100 : 10; let left = pack * (0.4 + again());
  const taken = [...JOBS.filter((job) => job.article === item.id).map((job) => [job.day, job.amount] as const), ...SALES.filter((sale) => sale.article === item.id).map((sale) => [sale.day, sale.amount] as const)];
  const supplier = item.type === 'tube' ? 'Bike wholesaler' : info?.unit === 'g' ? pick([['3DJake', 3], ['Bambu Lab', 2]] as const, again) : 'Local supplier';
  return taken.flatMap(([day, amount]) => { left -= amount; if (left > pack * 0.25) return []; left += pack; return [{ day, kind: 'Stock' as const, article: item.id, what: `${item.variant} · ${item.name}`, from: supplier, amount: pack * cost * (0.94 + again() * 0.14) }]; });
});
for (let day = addDays(FIRST_DAY, 9); day < TODAY; day = addDays(day, 9 + Math.floor(again() * 20))) {
  const [what, from, amount] = pick([[['Nozzles', '3D printing', 31], 3], [['PTFE tubes and couplings', '3D printing', 12], 2], [['Lens and mirror set', 'Laser', 54], 1], [['Blades for the vinyl cutter', 'Textile', 18], 2], [['Needles and stabiliser', 'Textile', 24], 2], [['Sandpaper and glue', 'Workshop', 16], 3], [['End mills', 'Workshop', 37], 1]] as const, again);
  PURCHASES.push({ day, kind: 'Working groups', what, from, amount: amount * (0.85 + again() * 0.3) });
}
PURCHASES.sort((a, b) => a.day.localeCompare(b.day));

/** People who may use a machine after its training. `people` is a number, never a list of names. */
export const TRAININGS = [
  { name: '3D printer', process: '3D printing', before: 212, perMonth: 14 }, { name: 'Laser cutter', process: 'Laser cutting', before: 96, perMonth: 7 },
  { name: 'Vinyl cutter', process: 'Vinyl cutting', before: 41, perMonth: 3 }, { name: 'Embroidery machine', process: 'Embroidery', before: 18, perMonth: 3 },
  { name: 'UV printer', process: 'UV printing', before: 9, perMonth: 2 }, { name: 'Minimill', process: 'Metalwork', before: 22, perMonth: 1 },
];

// PROTOTYPE: sample data for the redesign of the Machines area. People, jobs and problems are made up.
import type { Art } from './art';

export type Use = 'yes' | 'limits' | 'no';
export type Problem = { id: string; text: string; by: string; at: string; use: Use; owner: string | null; also: number };
export type Entry = { id: string; at: string; kind: 'status' | 'problem' | 'maintenance' | 'printer'; text: string; by?: string };
/** What the printer reports for a slot; `spool` when Core knows the tag */
export type Seen = { name: string; color: string; tag?: string; spool?: string };
/** `spool` is the name of the mounted filament, `id` its spool number, `tag` the NFC tag stored with it */
export type Slot = { name: string; spool: string | null; id?: string; color?: string; grams?: number; tag?: string; customer?: boolean; seen?: Seen };
export type Now = { job: string; person: string; progress: number; ends: string; left: string; overdue?: string };
export type Machine = {
  id: string;
  name: string;
  place?: boolean;
  art: Art;
  process: string;
  group: string | null;
  use: Use;
  why?: 'broken' | 'maintenance';
  note?: string;
  until?: string;
  setBy?: string;
  now?: Now;
  idle: string;
  problems: Problem[];
  /** Last ten runs, newest last */
  runs: boolean[];
  hours?: number;
  /** The last time somebody read the hours off the machine; the runs since then are added */
  read?: { at: string; hours: number };
  /** Days of the last 90 on which it was not fully usable: from (days ago), length, and how */
  off: [number, number, Use][];
  slots?: Slot[];
  temps?: string;
  connection?: 'online' | 'offline';
  helpers: { name: string; here: boolean }[];
  links: string[];
  tip?: string;
  /** Who is working on a maintenance right now, and its plan */
  working?: { plan: string; by: string; blocks: boolean };
  log: Entry[];
  retired?: boolean;
  device: string;
};
/** Days, operating hours and runs; whichever comes first makes it due */
export type Interval = { days?: number; hours?: number; runs?: number };
export type Done = { at: string; by: string; hours: number; note: string };
export type Plan = {
  id: string;
  machine: string;
  task: string;
  every: Interval;
  used: Interval;
  steps: string[];
  minutes: number;
  /** Null: whoever of the group has time */
  who: string | null;
  part: { name: string; stock: string } | null;
  /** The machine is in maintenance while somebody works on it */
  blocks: boolean;
  /** Days before it is due from which it is in the to-dos */
  ahead: number;
  done: Done[];
};

export const GROUPS = ['3D printing', 'Laser & vinyl', 'Textile & print', 'Metal'];
export const ME = 'Hannah Fischer';
let next = 0;
export const newId = () => `n${next++}`;
const problem = (text: string, by: string, at: string, use: Use, owner: string | null = null, also = 0): Problem => ({ id: newId(), text, by, at, use, owner, also });
const entry = (at: string, kind: Entry['kind'], text: string, by?: string): Entry => ({ id: newId(), at, kind, text, by });
const runs = (text: string) => [...text].map((c) => c === 'o');
const FDM = 'FDM 3D printer';
/** Spools the printer reads as mounted; those with a tag are known by it */
const ams = (...rows: [spool: string, color: string, grams: number, id: string, tag?: string][]): Slot[] =>
  rows.map(([spool, color, grams, id, tag], i) => ({ name: `${i + 1}`, spool, color, grams, id, tag, seen: { name: spool, color, tag, spool: tag && id } }));

export const initialMachines: Machine[] = [
  {
    id: 'h2d', name: 'Bambulab H2D', art: 'bambu', process: FDM, group: '3D printing', use: 'yes', idle: 'Last job 1 Dec',
    now: { job: 'print-210ded0a', person: 'Jonas Bauer', progress: 0.98, ends: '1 Dec, 17:50', left: '', overdue: 'Should have ended on 1 Dec. The printer has not reported since.' },
    problems: [], runs: runs('ooxooooooo'), hours: 820, off: [[61, 3, 'no']], connection: 'offline',
    slots: [...ams(['ABS Red', '#d4202c', 640, 'S-0101', '04:A1:22:9F'], ['ABS Black', '#111111', 310, 'S-0102', '04:A1:23:07'], ['PLA Matte Ivory', '#f3efe2', 905, 'S-0133'], ['PLA Basic Blue', '#0a2989', 88, 'S-0087', '04:3D:70:C5']), { name: 'HT', spool: 'PLA Basic Black', id: 'S-0140', color: '#000000', grams: 720 }],
    helpers: [{ name: 'Jana Lehner', here: true }, { name: 'Nico Maier', here: false }], links: ['Manual', 'Clean the nozzle'], tip: 'Wipe the plate with isopropanol, never with acetone.',
    log: [entry('1 Dec, 08:48', 'printer', 'Connection lost'), entry('24 Oct', 'status', 'Can be used again', 'Jana Lehner'), entry('21 Oct', 'problem', 'Left nozzle clogged', 'Nico Maier')], device: 'Bambu Lab H2D',
  },
  {
    id: 'x1c-01', name: 'Bambulab X1C 01', art: 'bambu', process: FDM, group: '3D printing', use: 'yes', idle: '',
    now: { job: 'Gearbox housing', person: 'Alex Brunner', progress: 0.62, ends: 'today, 16:20', left: '1 h 35 min' },
    problems: [problem('Squeaks when the bed moves down', 'Nico Maier', '22 Dec', 'yes', null, 2)], runs: runs('oooxoooooo'), hours: 1310, read: { at: '12 Dec', hours: 1262 }, off: [[33, 2, 'limits']], connection: 'online', temps: 'Nozzle 220 °C, bed 55 °C',
    slots: [
      ...ams(['PLA Basic Orange', '#ff6a13', 412, 'S-0121', '04:5B:9A:1E'], ['PLA Basic Jade White', '#ffffff', 960, 'S-0144']),
      { name: '3', spool: 'PETG HF Blue', id: 'S-0093', color: '#002e96', grams: 55, tag: '04:66:0F:B8', seen: { name: 'PETG HF Red', color: '#bc0900', tag: '04:E2:90:3B', spool: 'S-0151' } },
      { name: '4', spool: null, seen: { name: 'PLA Silk Gold', color: '#e4bd68', tag: '04:9D:41:7A' } },
    ],
    helpers: [{ name: 'Jana Lehner', here: true }, { name: 'Alex Brunner', here: true }, { name: 'Nico Maier', here: false }], links: ['Manual', 'Load a spool'], tip: 'TPU only on the external spool, never in the AMS.',
    log: [entry('22 Dec', 'problem', 'Squeaks when the bed moves down', 'Nico Maier'), entry('12 Dec', 'maintenance', 'Rods cleaned and greased', 'Jana Lehner'), entry('9 Dec, 18:02', 'printer', 'Filament ran out in slot 3'), entry('24 Nov', 'status', 'Can be used again', 'Jana Lehner'), entry('22 Nov', 'status', 'With limits: only PLA, enclosure fan broken', 'Jana Lehner')], device: 'Bambu Lab X1 Carbon',
  },
  {
    id: 'x1c-02', name: 'Bambulab X1C 02', art: 'bambu', process: FDM, group: '3D printing', use: 'limits', note: 'No multi-colour prints, the AMS jams', setBy: 'Jana Lehner, 23 Dec', idle: 'Last job yesterday',
    problems: [problem('AMS pulls the filament back and jams', 'Alex Brunner', '23 Dec', 'limits', 'Jana Lehner', 1)], runs: runs('ooxoxoxxoo'), hours: 990, off: [[2, 3, 'limits'], [48, 6, 'no']], connection: 'online', temps: 'Nozzle 24 °C, bed 22 °C',
    slots: ams(['PLA Basic Black', '#000000', 540, 'S-0112', '04:0C:88:E1'], ['PLA Basic Red', '#c12e1f', 330, 'S-0109', '04:0C:91:4D']).concat([{ name: '3', spool: null }, { name: '4', spool: null }]),
    helpers: [{ name: 'Jana Lehner', here: true }, { name: 'Nico Maier', here: false }], links: ['Manual', 'Clear an AMS jam'],
    log: [entry('23 Dec', 'status', 'With limits: no multi-colour prints, the AMS jams', 'Jana Lehner'), entry('23 Dec', 'problem', 'AMS pulls the filament back and jams', 'Alex Brunner'), entry('14 Nov', 'maintenance', 'Hotend replaced', 'Jana Lehner')], device: 'Bambu Lab X1 Carbon',
  },
  {
    id: 'prusa', name: 'Prusa Core One', art: 'prusa', process: FDM, group: '3D printing', use: 'yes', idle: 'Last job 2 days ago', problems: [], runs: runs('oooooooxoo'), hours: 260, off: [],
    slots: [{ name: '1', spool: 'PETG Basic Black', id: 'S-0077', color: '#000000', grams: 480 }],
    helpers: [{ name: 'Alex Brunner', here: true }], links: ['Manual'], log: [entry('3 Dec', 'maintenance', 'Belts checked', 'Alex Brunner')], device: 'Prusa Core One',
  },
  {
    id: 'scanner', name: 'Scanner', art: 'scanner', process: 'Scanning', group: '3D printing', use: 'yes', idle: 'Last job 11 Dec', problems: [], runs: runs('oooooooooo'), hours: 31, off: [],
    helpers: [{ name: 'Nico Maier', here: false }], links: ['First scan'], log: [], device: 'EinScan-SP V2',
  },
  {
    id: 'laser', name: 'Muse A3 Lasercutter', art: 'laser', process: 'Laser cutting', group: 'Laser & vinyl', use: 'no', why: 'broken', note: 'Exhaust fan does not start', until: '8 Jan', setBy: 'Lea Winter, 19 Dec', idle: 'Last job 19 Dec',
    problems: [problem('Exhaust fan does not start', 'Lea Winter', '19 Dec', 'no', 'Lea Winter', 3), problem('Lens has a scratch', 'Jonas Bauer', '12 Dec', 'yes')], runs: runs('ooooooooxo'), hours: 540, off: [[6, 7, 'no'], [40, 4, 'no']],
    helpers: [{ name: 'Lea Winter', here: false }, { name: 'Jana Lehner', here: true }], links: ['Manual', 'Settings for wood and acrylic'], tip: 'No PVC and no vinyl, the fumes are toxic.',
    log: [entry('19 Dec', 'status', 'Out of use: exhaust fan does not start', 'Lea Winter'), entry('19 Dec', 'problem', 'Exhaust fan does not start', 'Lea Winter'), entry('12 Dec', 'problem', 'Lens has a scratch', 'Jonas Bauer'), entry('1 Dec', 'maintenance', 'Lens and mirrors cleaned', 'Lea Winter')], device: 'Muse A3',
  },
  {
    id: 'vinyl', name: 'Vinylcutter', art: 'vinyl', process: 'Vinyl cutting', group: 'Laser & vinyl', use: 'yes', idle: 'Last job yesterday', problems: [], runs: runs('oooxoooooo'), hours: 96, off: [[70, 1, 'limits']],
    helpers: [{ name: 'Lea Winter', here: false }], links: ['Change the blade'], log: [entry('16 Oct', 'maintenance', 'Blade replaced', 'Lea Winter')], device: 'Vinylcutter',
  },
  {
    id: 'embroidery', name: 'Brother Entrepreneur Pro X', art: 'embroidery', process: 'Embroidery', group: 'Textile & print', use: 'yes', idle: '',
    now: { job: 'Patches for the choir', person: 'Mia Gruber', progress: 0.35, ends: 'today, 17:05', left: '2 h 20 min' },
    problems: [], runs: runs('ooooxooooo'), hours: 175, off: [], helpers: [{ name: 'Mia Gruber', here: true }], links: ['Thread the needles'], log: [entry('6 Dec', 'maintenance', 'Hook oiled', 'Mia Gruber')], device: 'Brother PR1055X',
  },
  {
    id: 'uv', name: 'Eufymake UV', art: 'uv', process: 'UV printing', group: 'Textile & print', use: 'no', why: 'maintenance', note: 'Print head cleaning runs until tomorrow', until: '26 Dec', setBy: 'Mia Gruber, today', idle: 'Last job 18 Dec', problems: [], runs: runs('oxoooxoooo'), hours: 58, off: [[0, 1, 'no'], [25, 5, 'no']],
    helpers: [{ name: 'Mia Gruber', here: true }], links: ['Clean the print head'], log: [entry('today', 'status', 'Out of use: maintenance, print head cleaning', 'Mia Gruber')], device: 'eufyMake E1',
  },
  { id: 'sublimation', name: 'Sublimation Print', art: 'heat', process: 'Sublimation', group: 'Textile & print', use: 'yes', idle: 'Last job 15 Dec', problems: [], runs: runs('oooooooooo'), hours: 22, off: [], helpers: [{ name: 'Mia Gruber', here: true }], links: ['Mugs, step by step'], log: [], device: 'Epson SC-F100' },
  { id: 'screen', name: 'Screen printing', art: 'screen', process: 'Screen printing', group: 'Textile & print', use: 'yes', idle: 'Last job 2 Dec', problems: [], runs: runs('ooooooxooo'), hours: 40, off: [], helpers: [], links: [], log: [], device: 'Siebdruck' },
  { id: 'mill', name: 'Minimill', art: 'drill', process: 'Metalwork', group: 'Metal', use: 'yes', idle: 'Last job 9 Dec', problems: [], runs: runs('oooooooooo'), hours: 64, off: [[12, 2, 'no']], helpers: [{ name: 'Nico Maier', here: false }], links: ['Speeds and feeds'], log: [entry('13 Dec', 'status', 'Can be used again', 'Nico Maier')], device: 'Minimill' },
  { id: 'lathe', name: 'Lathe', art: 'metal', process: 'Metalwork', group: null, use: 'yes', idle: 'No jobs yet', problems: [], runs: [], hours: 0, off: [], helpers: [], links: [], log: [], device: 'Drehbank' },
  { id: 'solder', name: 'Soldering corner', place: true, art: 'bench', process: 'Place', group: '3D printing', use: 'yes', idle: '', problems: [problem('Solder wick is used up', 'Jonas Bauer', '20 Dec', 'yes')], runs: [], off: [], helpers: [{ name: 'Alex Brunner', here: true }], links: [], log: [entry('20 Dec', 'problem', 'Solder wick is used up', 'Jonas Bauer')], device: '' },
  { id: 'x1c-old', name: 'Ender 3', art: 'prusa', process: FDM, group: null, use: 'no', idle: 'Last job in March', problems: [], runs: [], hours: 2100, off: [], helpers: [], links: [], log: [], retired: true, device: '' },
];

const plan = (
  machine: string, task: string, every: Interval, used: Interval, steps: string[], minutes: number, who: string | null,
  more: Partial<Pick<Plan, 'part' | 'blocks' | 'ahead' | 'done'>> = {},
): Plan => ({ id: newId(), machine, task, every, used, steps, minutes, who, part: null, blocks: true, ahead: 7, done: [], ...more });
const RODS = ['Switch the printer off', 'Wipe the rods with a dry cloth', 'Wipe the rods with isopropanol', 'Grease the lead screws', 'Move the bed up and down once'];
export const initialPlans: Plan[] = [
  plan('vinyl', 'Replace the blade', { days: 60, runs: 150 }, { days: 70, runs: 88 }, ['Unlock the holder', 'Swap the blade', 'Set the depth', 'Cut the test square'], 10, null, { part: { name: 'Blade 45°', stock: '3 in stock' }, done: [{ at: '16 Oct', by: 'Lea Winter', hours: 81, note: 'Old blade was chipped' }, { at: '20 Aug', by: 'Lea Winter', hours: 66, note: '' }] }),
  plan('h2d', 'Clean and grease the rods', { hours: 200, days: 120 }, { hours: 204, days: 71 }, RODS, 30, 'Jana Lehner', { part: { name: 'Lubricant grease', stock: '1 in stock' }, done: [{ at: '15 Oct', by: 'Jana Lehner', hours: 616, note: '' }] }),
  plan('x1c-02', 'Clean the AMS rollers', { runs: 100 }, { runs: 94 }, ['Take the spools out', 'Wipe the rollers', 'Check the feeder for dust'], 15, 'Jana Lehner', { blocks: false, done: [{ at: '2 Oct', by: 'Jana Lehner', hours: 804, note: 'Lots of dust from PLA CF' }] }),
  plan('laser', 'Clean lens and mirrors', { days: 30, hours: 40 }, { days: 24, hours: 17 }, ['Let the machine cool down', 'Take the lens out', 'Clean it with lens tissue', 'Clean the three mirrors', 'Test cut in 3 mm plywood'], 20, 'Lea Winter', { part: { name: 'Lens tissue', stock: 'None left' }, done: [{ at: '1 Dec', by: 'Lea Winter', hours: 523, note: '' }, { at: '2 Nov', by: 'Lea Winter', hours: 497, note: 'Second mirror slightly burnt' }] }),
  plan('embroidery', 'Oil the hook', { hours: 40 }, { hours: 22 }, ['Take the bobbin out', 'One drop of oil on the hook', 'Sew on scrap fabric'], 5, 'Mia Gruber', { blocks: false, part: { name: 'Sewing machine oil', stock: '2 in stock' }, done: [{ at: '6 Dec', by: 'Mia Gruber', hours: 153, note: '' }] }),
  plan('x1c-01', 'Clean and grease the rods', { hours: 200, days: 120 }, { hours: 48, days: 13 }, RODS, 30, 'Jana Lehner', { part: { name: 'Lubricant grease', stock: '1 in stock' }, done: [{ at: '12 Dec', by: 'Jana Lehner', hours: 1262, note: '' }, { at: '3 Sep', by: 'Nico Maier', hours: 1071, note: 'Left rod had glue on it' }] }),
  plan('x1c-01', 'Replace the nozzle wiper', { hours: 500 }, { hours: 471 }, ['Unscrew the old wiper', 'Fit the new one', 'Run the calibration'], 10, ME, { blocks: false, part: { name: 'Nozzle wiper', stock: '4 in stock' }, done: [{ at: '8 May', by: 'Jana Lehner', hours: 839, note: '' }] }),
  plan('prusa', 'Check the belts', { days: 90 }, { days: 22 }, ['Measure the belt tension', 'Tighten when below 85 Hz'], 10, 'Alex Brunner', { done: [{ at: '3 Dec', by: 'Alex Brunner', hours: 251, note: '' }] }),
];

/** Hours and runs per day at the usual pace of a machine, to say on which day something will be due */
const PACE = { hours: 4, runs: 1.5 };
const UNIT = { days: ['day', 'days'], hours: ['h', 'h'], runs: ['run', 'runs'] } as const;
const KINDS = ['days', 'hours', 'runs'] as const;
export const everyText = (every: Interval) => `Every ${KINDS.filter((k) => every[k]).map((k) => `${every[k]} ${UNIT[k][every[k] === 1 ? 0 : 1]}`).join(' or ')}`;
/** How far a plan is: the kind that comes first, its share, and the days left at the usual pace */
export function progressOf(p: Plan) {
  const all = KINDS.filter((k) => p.every[k]).map((k) => {
    const [limit, used] = [p.every[k]!, p.used[k] ?? 0];
    return { share: used / limit, days: Math.round((limit - used) / (k === 'days' ? 1 : PACE[k])), detail: `${used} of ${limit} ${UNIT[k][1]}` };
  });
  const first = all.sort((a, b) => a.days - b.days)[0] ?? { share: 0, days: 999, detail: '' };
  const { days } = first;
  const due = days < 0 ? `${-days} ${days === -1 ? 'day' : 'days'} late` : days === 0 ? 'Due today' : `In ${days} ${days === 1 ? 'day' : 'days'}`;
  return { ...first, due, tone: days <= 0 ? 'late' : days <= p.ahead ? 'soon' : 'ok' } as const;
}
export const byDue = (a: Plan, b: Plan) => progressOf(a).days - progressOf(b).days;

export const useText = (m: Pick<Machine, 'use' | 'why'>) => (m.use === 'yes' ? 'Works' : m.use === 'limits' ? 'With limits' : m.why === 'maintenance' ? 'Maintenance' : 'Out of order');
export type State = 'free' | 'running' | 'limits' | 'maintenance' | 'broken' | 'check' | 'retired';
/** The one word a machine shows everywhere: whether it may be used comes first, then whether it is taken. */
export const stateOf = (m: Machine): State =>
  m.retired ? 'retired' : m.working?.blocks ? 'maintenance' : m.use === 'no' ? (m.why === 'maintenance' ? 'maintenance' : 'broken') : m.now?.overdue ? 'check' : m.now ? 'running' : m.use === 'limits' ? 'limits' : 'free';
export const canSet = (m: Machine, manager: boolean) => manager || m.group === '3D printing';

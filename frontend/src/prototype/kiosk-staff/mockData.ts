// Prototype only: all data is mocked and lives in the ProtoContext state.

export type Role = 'Visitor' | 'Trainee' | 'Supervisor';

export interface Person {
  id: string;
  name: string;
  role: Role;
  /** Check-in time, HH:MM. */
  since: string;
  method: string;
}

/** Everyone with an account, here or not (the staff wizard can pick any of them). */
export interface DirectoryPerson {
  id: string;
  name: string;
  role: Role;
}

export const directory: DirectoryPerson[] = [
  { id: 'd1', name: 'Anna Berger', role: 'Visitor' },
  { id: 'd2', name: 'Benedikt Fuchs', role: 'Supervisor' },
  { id: 'd3', name: 'Clara Lechner', role: 'Visitor' },
  { id: 'd4', name: 'David Pichler', role: 'Trainee' },
  { id: 'd5', name: 'Elena Moser', role: 'Visitor' },
  { id: 'd6', name: 'Felix Hofer', role: 'Supervisor' },
  { id: 'd7', name: 'Hannah Bauer', role: 'Visitor' },
  { id: 'd8', name: 'Jakob Wagner', role: 'Visitor' },
  { id: 'd9', name: 'Katharina Eder', role: 'Trainee' },
  { id: 'd10', name: 'Lukas Schwarz', role: 'Visitor' },
  { id: 'd11', name: 'Maximilian Brunner', role: 'Supervisor' },
  { id: 'd12', name: 'Sophie Winkler', role: 'Visitor' },
];

export const initialPeople: Person[] = [
  { id: 'p1', name: 'Lena Gruber', role: 'Visitor', since: '10:12', method: 'PIN' },
  { id: 'p2', name: 'Jonas Mayer', role: 'Visitor', since: '10:40', method: 'NFC card' },
  { id: 'p3', name: 'Mia Huber', role: 'Trainee', since: '09:55', method: 'Password' },
  { id: 'p4', name: 'Alex Steiner', role: 'Supervisor', since: '09:30', method: 'PIN' },
  { id: 'p5', name: 'Jana Wolf', role: 'Supervisor', since: '11:05', method: 'Email code' },
];

export interface UploadedFile {
  id: string;
  name: string;
  /** Size in bytes. */
  size: number;
  /** Arrival time, HH:MM. */
  at: string;
  source: 'Phone' | 'Phone';
}

export const initialFiles: Record<string, UploadedFile[]> = {
  p1: [{ id: 'f1', name: 'bracket-v3.3mf', size: 2_400_000, at: '10:31', source: 'Phone' }],
  p2: [],
  p3: [
    { id: 'f2', name: 'enclosure-top.stl', size: 8_100_000, at: '10:02', source: 'Phone' },
    { id: 'f3', name: 'logo.svg', size: 54_000, at: '10:04', source: 'Phone' },
  ],
  p4: [],
  p5: [],
};

export interface Article {
  id: string;
  name: string;
  hex: string;
  material: string;
  defaultNetG: number;
}

export const filamentArticles: Article[] = [
  { id: 'a1', name: 'PLA Basic · Jade White · Bambu', hex: '#e8efe9', material: 'PLA Basic', defaultNetG: 1000 },
  { id: 'a2', name: 'PETG HF · Black · Bambu', hex: '#222222', material: 'PETG HF', defaultNetG: 1000 },
  { id: 'a3', name: 'PLA · Galaxy Black · Prusament', hex: '#2b2d3a', material: 'PLA', defaultNetG: 1000 },
  { id: 'a4', name: 'PLA Basic · Bambu Green · Bambu', hex: '#3f8e43', material: 'PLA Basic', defaultNetG: 1000 },
  { id: 'a5', name: 'PETG · Orange · Prusament', hex: '#e8741e', material: 'PETG', defaultNetG: 1000 },
  { id: 'a6', name: 'TPU 95A · Grey · Bambu', hex: '#8d8f94', material: 'TPU 95A', defaultNetG: 500 },
];

export interface Spool {
  id: string;
  articleId: string;
  remainingG: number;
}

export const initialSpools: Spool[] = [
  { id: 'S-0131', articleId: 'a2', remainingG: 742 },
  { id: 'S-0132', articleId: 'a3', remainingG: 910 },
  { id: 'S-0133', articleId: 'a4', remainingG: 388 },
  { id: 'S-0135', articleId: 'a1', remainingG: 1000 },
  { id: 'S-0136', articleId: 'a5', remainingG: 615 },
  { id: 'S-0138', articleId: 'a1', remainingG: 954 },
  { id: 'S-0139', articleId: 'a2', remainingG: 820 },
  { id: 'S-0140', articleId: 'a6', remainingG: 230 },
];

export interface DetectedTag {
  id: string;
  /** Shortened tag UID; null when the printer reports filament without an RFID tag (not Bambu), set by hand on the
   * printer: then only material and colour are known. */
  tag: string | null;
  /** For filament without a tag: the material the printer reports, e.g. "PLA". */
  material?: string;
  articleId: string | null;
  description: string;
  hex: string;
  machineId: string;
  slotId: string;
  /** Inventory spool already carrying this tag, if any. */
  spoolId: string | null;
}

export const initialTags: DetectedTag[] = [
  {
    // AMS 1 holds S-0131 (PETG HF Black) in the system, but the printer reads the tag of S-0135.
    id: 't5',
    tag: '5C1D…88F2',
    articleId: 'a1',
    description: 'Bambu PLA Basic · Jade White',
    hex: '#e8efe9',
    machineId: 'h2d',
    slotId: 'ams1',
    spoolId: 'S-0135',
  },
  {
    // AMS 1 of the X1C holds S-0132 (PLA Galaxy Black) in the system, but the printer was set to orange PETG.
    id: 't6',
    tag: null,
    articleId: null,
    material: 'PETG',
    description: 'PETG · Orange',
    hex: '#e8741e',
    machineId: 'x1c',
    slotId: 'ams1',
    spoolId: null,
  },
  {
    id: 't4',
    tag: null,
    articleId: null,
    material: 'PLA',
    description: 'PLA · Red',
    hex: '#c62828',
    machineId: 'x1c',
    slotId: 'ams2',
    spoolId: null,
  },
  {
    id: 't1',
    tag: '3A9F…C21B',
    articleId: 'a1',
    description: 'Bambu PLA Basic · Jade White',
    hex: '#e8efe9',
    machineId: 'h2d',
    slotId: 'ams2',
    spoolId: 'S-0138',
  },
  {
    id: 't2',
    tag: '7B04…19AE',
    articleId: 'a4',
    description: 'Bambu PLA Basic · Bambu Green',
    hex: '#3f8e43',
    machineId: 'h2d',
    slotId: 'ams4',
    spoolId: null,
  },
  {
    id: 't3',
    tag: 'D1E8…5F70',
    articleId: 'a2',
    description: 'Bambu PETG HF · Black',
    hex: '#222222',
    machineId: 'x1c',
    slotId: 'ams3',
    spoolId: null,
  },
];

export interface Slot {
  id: string;
  label: string;
  spoolId: string | null;
  /** Filament the recipient brought, mounted without an inventory spool. */
  own?: { label: string; material: string } | null;
}

export type MachineStatus = 'printing' | 'idle' | 'error' | 'offline';

export interface Machine {
  id: string;
  name: string;
  kind: 'printer' | 'laser';
  status: MachineStatus;
  progress?: number;
  timeLeft?: string;
  error?: string;
  slots: Slot[];
}

const ams = (mounted: Array<string | null>, ext: string | null = null): Slot[] => [
  ...mounted.map((spoolId, index) => ({ id: `ams${index + 1}`, label: `AMS ${index + 1}`, spoolId })),
  { id: 'ext', label: 'External', spoolId: ext },
];

export const initialMachines: Machine[] = [
  {
    id: 'h2d',
    name: 'Bambu H2D',
    kind: 'printer',
    status: 'printing',
    progress: 64,
    timeLeft: '1 h 12 min left',
    // AMS 2 was mounted on its own when the printer read the spool's tag.
    slots: ams(['S-0131', 'S-0138', 'S-0133', null]),
  },
  { id: 'x1c', name: 'Bambu X1C', kind: 'printer', status: 'idle', slots: ams(['S-0132', null, null, null], 'S-0136') },
  {
    id: 'core1',
    name: 'Prusa CORE One',
    kind: 'printer',
    status: 'error',
    error: 'Nozzle clog detected',
    slots: [{ id: 'single', label: 'Spool holder', spoolId: 'S-0140' }],
  },
  {
    id: 'mk4',
    name: 'Prusa MK4',
    kind: 'printer',
    status: 'offline',
    slots: [{ id: 'single', label: 'Spool holder', spoolId: null }],
  },
  { id: 'trotec', name: 'Trotec Speedy 300', kind: 'laser', status: 'idle', slots: [] },
];

export interface Run {
  id: string;
  machine: string;
  file: string;
  started: string;
  duration: string;
  status: 'finished' | 'printing' | 'failed';
}

export const initialRuns: Run[] = [
  {
    id: 'r1',
    machine: 'Bambu H2D',
    file: 'phone-stand.3mf',
    started: '10:48',
    duration: '2 h 05 min',
    status: 'printing',
  },
  {
    id: 'r2',
    machine: 'Bambu X1C',
    file: 'gear-set.gcode',
    started: '09:20',
    duration: '1 h 34 min',
    status: 'finished',
  },
  {
    id: 'r3',
    machine: 'Prusa CORE One',
    file: 'cable-clip.bgcode',
    started: '08:55',
    duration: '0 h 18 min',
    status: 'failed',
  },
  {
    id: 'r4',
    machine: 'Bambu X1C',
    file: 'planter-pot.3mf',
    started: 'Yesterday 17:40',
    duration: '4 h 10 min',
    status: 'finished',
  },
];

/** Every machine a job can be created for, as "Process · Machine" (the wizard's machine step). */
/** `rate`: Students price per hour of machine time. */
export const jobMachines: Array<{ name: string; process: string; location: string; rate: number }> = [
  { name: 'Bambu H2D', process: '3D printing', location: '3D print room', rate: 1.2 },
  { name: 'Bambu X1C', process: '3D printing', location: '3D print room', rate: 1.0 },
  { name: 'Bambu P1S #1', process: '3D printing', location: '3D print room', rate: 0.8 },
  { name: 'Bambu P1S #2', process: '3D printing', location: '3D print room', rate: 0.8 },
  { name: 'Prusa CORE One', process: '3D printing', location: '3D print room', rate: 0.9 },
  { name: 'Prusa MK4', process: '3D printing', location: '3D print room', rate: 0.7 },
  { name: 'Formlabs Form 3', process: 'Resin printing', location: '3D print room', rate: 2.5 },
  { name: 'Trotec Speedy 300', process: 'Laser cutting', location: 'Laser room', rate: 4.8 },
  { name: 'Epilog Fusion Edge', process: 'Laser cutting', location: 'Laser room', rate: 4.2 },
  { name: 'Shaper Origin', process: 'CNC milling', location: 'Wood workshop', rate: 3.0 },
  { name: 'Stepcraft D.840', process: 'CNC milling', location: 'Wood workshop', rate: 3.5 },
  { name: 'Roland GS2-24', process: 'Vinyl cutting', location: 'Electronics lab', rate: 1.5 },
  { name: 'Brother PR1055X', process: 'Embroidery', location: 'Textile corner', rate: 2.0 },
  { name: 'Mayku FormBox', process: 'Vacuum forming', location: 'Wood workshop', rate: 1.0 },
];

export const processes = jobMachines.map((machine) => `${machine.process} · ${machine.name}`);

export interface PricingGroup {
  name: string;
  /** Multiplier on the base rate. */
  factor: number;
}

export const pricingGroups: PricingGroup[] = [
  { name: 'Students', factor: 1 },
  { name: 'Staff & members', factor: 0.75 },
  { name: 'External', factor: 2.9167 },
];

/** An inventory article as the app's material picker shows it. `rate` is the Students price per unit. */
export interface CatalogItem {
  id: string;
  category: string;
  name: string;
  manufacturer: string;
  colorName?: string;
  hex?: string;
  stock: number;
  lowStock?: boolean;
  unit: 'g' | 'm²' | 'ml' | 'm' | 'piece';
  location: string;
  rate: number;
  /** Processes whose machines use it; empty = sold only. */
  processes: string[];
}

export const catalog: CatalogItem[] = [
  {
    id: 'a1',
    category: 'PLA',
    name: 'PLA Basic Jade White',
    manufacturer: 'Bambu Lab',
    colorName: 'Jade White',
    hex: '#e8efe9',
    stock: 3400,
    unit: 'g',
    location: 'Shelf A2',
    rate: 0.03,
    processes: ['3D printing'],
  },
  {
    id: 'a2',
    category: 'PETG',
    name: 'PETG HF Black',
    manufacturer: 'Bambu Lab',
    colorName: 'Black',
    hex: '#222222',
    stock: 1742,
    unit: 'g',
    location: 'Shelf A3',
    rate: 0.035,
    processes: ['3D printing'],
  },
  {
    id: 'a3',
    category: 'PLA',
    name: 'PLA Galaxy Black',
    manufacturer: 'Prusament',
    colorName: 'Galaxy Black',
    hex: '#2b2d3a',
    stock: 910,
    unit: 'g',
    location: 'Shelf A2',
    rate: 0.03,
    processes: ['3D printing'],
  },
  {
    id: 'a4',
    category: 'PLA',
    name: 'PLA Basic Bambu Green',
    manufacturer: 'Bambu Lab',
    colorName: 'Bambu Green',
    hex: '#3f8e43',
    stock: 388,
    lowStock: true,
    unit: 'g',
    location: 'Shelf A2',
    rate: 0.03,
    processes: ['3D printing'],
  },
  {
    id: 'a5',
    category: 'PETG',
    name: 'PETG Orange',
    manufacturer: 'Prusament',
    colorName: 'Orange',
    hex: '#e8741e',
    stock: 0,
    unit: 'g',
    location: 'Shelf A3',
    rate: 0.035,
    processes: ['3D printing'],
  },
  {
    id: 'a6',
    category: 'TPU',
    name: 'TPU 95A Grey',
    manufacturer: 'Bambu Lab',
    colorName: 'Grey',
    hex: '#8d8f94',
    stock: 500,
    unit: 'g',
    location: 'Shelf A4',
    rate: 0.06,
    processes: ['3D printing'],
  },
  {
    id: 'r1',
    category: 'Resin',
    name: 'Grey Resin V4',
    manufacturer: 'Formlabs',
    colorName: 'Grey',
    hex: '#7a7d82',
    stock: 2300,
    unit: 'ml',
    location: 'Cabinet R1',
    rate: 0.18,
    processes: ['Resin printing'],
  },
  {
    id: 'l1',
    category: 'Plywood',
    name: 'Poplar plywood 3 mm',
    manufacturer: 'Holz Graz',
    stock: 4.2,
    unit: 'm²',
    location: 'Laser rack',
    rate: 14,
    processes: ['Laser cutting', 'CNC milling'],
  },
  {
    id: 'l2',
    category: 'Acrylic',
    name: 'Acrylic 3 mm clear',
    manufacturer: 'Plexiglas',
    colorName: 'Clear',
    hex: '#dfeff5',
    stock: 1.6,
    unit: 'm²',
    location: 'Laser rack',
    rate: 38,
    processes: ['Laser cutting'],
  },
  {
    id: 'l3',
    category: 'MDF',
    name: 'MDF 4 mm',
    manufacturer: 'Holz Graz',
    stock: 0.8,
    lowStock: true,
    unit: 'm²',
    location: 'Laser rack',
    rate: 9,
    processes: ['Laser cutting', 'CNC milling'],
  },
  {
    id: 'v1',
    category: 'Vinyl',
    name: 'Plotter vinyl matt black',
    manufacturer: 'Oracal',
    colorName: 'Black',
    hex: '#1d1d1d',
    stock: 12,
    unit: 'm',
    location: 'Drawer E2',
    rate: 2.5,
    processes: ['Vinyl cutting'],
  },
  {
    id: 'e1',
    category: 'Thread',
    name: 'Embroidery thread red',
    manufacturer: 'Madeira',
    colorName: 'Red',
    hex: '#c62828',
    stock: 6,
    unit: 'piece',
    location: 'Textile box',
    rate: 3.2,
    processes: ['Embroidery'],
  },
  {
    id: 'k1',
    category: 'Accessories',
    name: 'Keyring blank',
    manufacturer: 'Generic',
    stock: 140,
    unit: 'piece',
    location: 'Counter',
    rate: 0.6,
    processes: [],
  },
];

export const staffPin = '2468';
export const acceptedFileTypes = [
  '.stl',
  '.3mf',
  '.obj',
  '.step',
  '.stp',
  '.gcode',
  '.bgcode',
  '.svg',
  '.dxf',
  '.pdf',
  '.png',
  '.jpg',
];

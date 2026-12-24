// PROTOTYPE: sample data for the redesign of the Website area. Device texts and materials are those of staging.
import sample from './sample.json';

export type Lang = 'de' | 'en';
export type Text = { de: string; en: string };
export type Article = { id: string; type: string; color: string | null; hex: string | null; variant: string | null; own: string | null; inStock: boolean };
export type Device = {
  id: string;
  name: string;
  area: string;
  kind: Text;
  summary: Text;
  specs: { label: Text; value: Text }[];
  ideas: Text[];
  steps: Text[];
  ownSteps: boolean;
  /** Names of the machines in the Workshop; empty for a workplace without one */
  machines: string[];
  process: string | null;
  competency: string | null;
  onWebsite: boolean;
  live: boolean;
  home: boolean;
  appointment: boolean;
  photo: string | null;
  isNew?: boolean;
};
export type Area = { id: string; name: Text };
export type MaterialType = { name: string; de: string; en: string; hint: string; section: string; shown: boolean };
export type Section = { id: string; name: Text; process: string | null; shape: 'spool' | 'roll' | 'part' };
export type News = {
  id: string;
  kind: 'post' | 'notice' | 'break';
  title: Text;
  text: Text;
  body: Text;
  status: 'draft' | 'live' | 'planned' | 'ended';
  from: string;
  until?: string;
  color: string;
  image: string | null;
  button: Text;
  link: string;
  screens?: boolean;
  shown?: boolean;
};

type RawText = { de: string; en?: string | null };
const text = (value: RawText): Text => ({ de: value.de, en: value.en ?? '' });
const norm = (value: string) => value.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/[^a-z0-9]+/g, '-');

// slug: machines in the Workshop, their process, the competency that hangs on the process through a training
const WORKSHOP: Record<string, [string[], string, string]> = {
  'bambu-lab-h2d': [['Bambulab H2D'], 'FDM 3D Printer', '3D printing'],
  'bambu-lab-x1-carbon': [['Bambulab X1C 01', 'Bambulab X1C 02'], 'FDM 3D Printer', '3D printing'],
  'prusa-core-one': [['Prusa Core One'], 'FDM 3D Printer', '3D printing'],
  'einscan-sp-v2': [['Scanner'], 'Scanning', '3D scanning'],
  'muse-a3': [['Muse A3 Lasercutter'], 'Lasercutter', 'Lasercutting'],
  vinylcutter: [['Vinylcutter'], 'Vinyl Cutting', 'Vinyl cutting'],
  minimill: [['Minimill'], 'MechanicalStuff', 'Milling'],
  drehbank: [['Lathe'], 'MechanicalStuff', 'Lathe'],
  'eufymake-e1': [['Eufymake UV'], 'UV Printer', 'UV printing'],
  'epson-sc-f100': [['Sublimation Print'], 'Sublimation', 'Sublimation printing'],
  'brother-pr1055x': [['Brother Entrepreneur Pro X'], 'Embroidery Maschine', 'Embroidery'],
  siebdruck: [['Screen printing'], 'ScreenPrinting', 'Screen printing'],
};
const FDM = 'FDM 3D Printer';

type RawDevice = { slug: string; name: string; category: RawText; kind: RawText; summary: RawText; specs: { label: RawText; value: RawText }[]; ideas: RawText[]; steps: RawText[] };
const raw = sample.devices as RawDevice[];

export const initialAreas: Area[] = [...new Map(raw.map((device) => [device.category.de, text(device.category)])).values()].map((name) => ({ id: norm(name.de), name }));

export const initialDevices: Device[] = [
  ...raw.map((device): Device => {
    const [machines, process, competency] = WORKSHOP[device.slug] ?? [[], null, null];
    const appointment = device.slug === 'siebdruck';
    return {
      id: device.slug,
      name: device.name,
      area: norm(device.category.de),
      kind: appointment ? { de: 'Siebdruck', en: 'Screen printing' } : text(device.kind),
      summary: text(device.summary),
      // The material of the printers comes from the inventory, the price from Pricing.
      specs: device.specs
        .filter((spec) => !(process === FDM && spec.label.de === 'Material') && spec.label.de !== 'Preis')
        .map((spec) => ({ label: text(spec.label), value: text(spec.value) })),
      ideas: device.ideas.map(text),
      steps: device.steps.map(text),
      ownSteps: process !== FDM,
      machines,
      process,
      competency,
      onWebsite: true,
      live: machines.length > 0 && !appointment,
      home: process === FDM,
      appointment,
      photo: null,
    };
  }),
  {
    id: 'example-machine',
    name: 'Example: new machine',
    area: '',
    kind: { de: '', en: '' },
    summary: { de: '', en: '' },
    specs: [],
    ideas: [],
    steps: raw[0]!.steps.map(text),
    ownSteps: false,
    machines: ['Example: new machine'],
    process: FDM,
    competency: '3D printing',
    onWebsite: false,
    live: true,
    home: false,
    appointment: false,
    photo: null,
    isNew: true,
  },
];

export const COMPETENCIES = ['3D printing', '3D scanning', 'Bike repair', 'Embroidery', 'Lasercutting', 'Lathe', 'Milling', 'Screen printing', 'Sublimation printing', 'UV printing', 'Vinyl cutting'];

type RawArticle = [string, string | null, string | null, string | null, string | null, number];
const rawArticles = sample.articles as RawArticle[];
export const articles: Article[] = rawArticles
  .filter(([type]) => type !== 'UV Ink')
  .map(([type, color, hex, variant, own, stock], index) => ({ id: `a${index}`, type, color, hex, variant, own: color ? null : own, inStock: stock === 1 }));
/** German names of the colours, each once. Today they are typed per article. */
export const initialColorNames: Record<string, string> = Object.fromEntries(rawArticles.filter((row) => row[1] && row[4]).map((row) => [row[1]!.toLowerCase(), row[4]!]));

export const initialSections: Section[] = [
  { id: 'filament', name: { de: 'Filament', en: 'Filament' }, process: FDM, shape: 'spool' },
  { id: 'folien', name: { de: 'Folien', en: 'Vinyl' }, process: 'Vinyl Cutting', shape: 'roll' },
  { id: 'sublimation', name: { de: 'Sublimation', en: 'Sublimation' }, process: 'Sublimation', shape: 'part' },
  { id: 'uv', name: { de: 'UV-Druck', en: 'UV printing' }, process: 'UV Printer', shape: 'part' },
  { id: 'fahrrad', name: { de: 'Fahrrad', en: 'Bicycle' }, process: null, shape: 'part' },
];
export const initialTypes: MaterialType[] = [
  { name: 'PLA', de: 'PLA', en: 'PLA', hint: 'Für den Anfang und fast alles', section: 'filament', shown: true },
  { name: 'PETG', de: 'PETG', en: 'PETG', hint: 'Hält mehr aus', section: 'filament', shown: true },
  { name: 'ABS', de: 'ABS', en: 'ABS', hint: 'Für Teile, die warm werden', section: 'filament', shown: true },
  { name: 'TPU', de: 'TPU', en: 'TPU', hint: 'Biegsam wie Gummi', section: 'filament', shown: true },
  { name: 'PA6', de: 'PA6', en: 'PA6', hint: 'Sehr zäh', section: 'filament', shown: true },
  { name: 'PVA', de: 'PVA', en: 'PVA', hint: '', section: 'filament', shown: true },
  { name: 'Support', de: 'Stützmaterial', en: 'Support', hint: '', section: 'filament', shown: true },
  { name: 'Vinyl', de: 'Vinyl', en: 'Vinyl', hint: 'Für glatte Flächen', section: 'folien', shown: true },
  { name: 'Sublimation', de: 'Rohlinge und Papier', en: 'Blanks and paper', hint: '', section: 'sublimation', shown: true },
  { name: 'UV Film', de: 'UV-Film', en: 'UV film', hint: '', section: 'uv', shown: true },
  { name: 'UV Sticker', de: 'UV-Aufkleber', en: 'UV stickers', hint: '', section: 'uv', shown: true },
  { name: 'UV Ink', de: 'UV-Tinte', en: 'UV ink', hint: '', section: 'uv', shown: false },
  { name: 'Bicycle Chains', de: 'Ketten', en: 'Chains', hint: '', section: 'fahrrad', shown: true },
  { name: 'Bicycle tubes', de: 'Schläuche', en: 'Tubes', hint: '', section: 'fahrrad', shown: true },
];

export const POST_COLORS = [
  { name: 'Purple', hex: '#be95ff' },
  { name: 'Yellow', hex: '#f1c21b' },
  { name: 'Orange', hex: '#ff832b' },
  { name: 'Teal', hex: '#3ddbd9' },
];
const none: Text = { de: '', en: '' };
export const initialNews: News[] = [
  {
    id: 'break-1', kind: 'break', status: 'live', from: '24 Dec 2026', until: '6 Jan 2027', color: '#f1c21b', image: null, shown: true, link: '', button: none, body: none,
    title: { de: 'Weihnachtsferien von 24. Dezember bis 6. Jänner', en: 'Christmas break from 24 December to 6 January' },
    text: { de: 'Der nächste Open Day danach ist am Donnerstag, 7. Jänner.', en: 'The next Open Day after that is on Thursday, 7 January.' },
  },
  {
    id: 'break-2', kind: 'break', status: 'planned', from: '1 Feb 2027', until: '28 Feb 2027', color: '#f1c21b', image: null, shown: true, link: '', button: none, body: none,
    title: { de: 'Semesterferien von 1. bis 28. Februar', en: 'Semester break from 1 to 28 February' },
    text: { de: 'Der nächste Open Day danach steht noch nicht fest.', en: 'The next Open Day after that is not planned yet.' },
  },
  {
    id: 'p1', kind: 'post', status: 'live', from: '22 Dec 2026', color: '#be95ff', image: null, link: '/geraete', button: { de: 'Zu den Geräten', en: 'See the machines' },
    title: { de: 'Sticken für Einsteiger', en: 'Embroidery for beginners' },
    text: { de: 'Vom Bild zum gestickten Patch: So läuft dein erstes Stickprojekt ab.', en: 'From picture to embroidered patch: how your first embroidery project works.' },
    body: {
      de: '## So geht es\n\n1. Motiv als Vektorgrafik vorbereiten\n2. Stiche in der Software festlegen\n3. Stoff einspannen und lossticken\n\n**Tipp:** Kleine Schrift wird unter 5 mm Höhe schnell unleserlich.',
      en: '## How it works\n\n1. Prepare your motif as a vector graphic\n2. Set the stitches in the software\n3. Hoop the fabric and start\n\n**Tip:** Small lettering below 5 mm quickly becomes unreadable.',
    },
  },
  {
    id: 'p2', kind: 'post', status: 'live', from: '15 Dec 2026', color: '#ff832b', image: null, link: '', button: none,
    title: { de: 'Rückblick auf den Reparaturabend', en: 'Looking back at the repair evening' },
    text: { de: 'Toaster, Lampen und ein Kassettendeck: ein Abend voller Reparaturen.', en: 'Toasters, lamps and a tape deck: an evening full of repairs.' },
    body: { de: '> Reparieren macht zu zweit einfach mehr Spaß.\n\nDanke an alle, die da waren.', en: '> Repairing is simply more fun together.\n\nThanks to everyone who came.' },
  },
  {
    id: 'p3', kind: 'post', status: 'planned', from: '4 Jan 2027', color: '#3ddbd9', image: null, link: '', button: none,
    title: { de: 'Was 2027 in der Werkstatt passiert', en: '' },
    text: { de: 'Neue Workshops, neue Zeiten und eine Bitte an euch.', en: '' },
    body: { de: 'Wir planen gerade das neue Jahr.', en: '' },
  },
];

export const translated = (value: Text) => value.de.trim() === '' || value.en.trim() !== '';
export function deviceGaps(device: Device): string[] {
  const texts = [device.kind, device.summary, ...device.ideas, ...device.steps];
  return [
    ...(device.summary.de.trim() ? [] : ['No description']),
    ...(device.photo ? [] : ['No photo']),
    ...(texts.every(translated) ? [] : ['English missing']),
  ];
}

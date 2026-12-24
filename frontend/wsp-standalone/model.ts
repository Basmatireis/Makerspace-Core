// PROTOTYPE: sample data for the redesign of the Website area. The materials are those of staging.
import sample from './sample.json';

export type Lang = 'de' | 'en';
export type Text = { de: string; en: string };
export type Article = { id: string; type: string; color: string | null; hex: string | null; variant: string | null; own: string | null; inStock: boolean };
/** A device as the website has it built in, with its text, photos and 3D model. */
export type Device = { id: string; name: string };
export type Machine = { name: string; process: string; /** Device of the website that shows the state of this machine */ device: string };
/** A category of the inventory. German names are only for the website; without one it shows the name of the inventory. */
export type MaterialType = { name: string; de: string; kind: 'Filament' | 'Consumable' | 'Part'; process: string | null; shown: boolean; variants: { name: string; de: string }[] };
export type News = {
  id: string;
  kind: 'post' | 'notice';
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
};

type RawText = { de: string; en?: string | null };
const text = (value: RawText): Text => ({ de: value.de, en: value.en ?? '' });
const norm = (value: string) => value.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/[^a-z0-9]+/g, '-');

// device of the website: its machines in the Workshop and their process
const WORKSHOP: Record<string, [string[], string]> = {
  'bambu-lab-h2d': [['Bambulab H2D'], 'FDM 3D Printer'],
  'bambu-lab-x1-carbon': [['Bambulab X1C 01', 'Bambulab X1C 02'], 'FDM 3D Printer'],
  'prusa-core-one': [['Prusa Core One'], 'FDM 3D Printer'],
  'einscan-sp-v2': [['Scanner'], 'Scanning'],
  'muse-a3': [['Muse A3 Lasercutter'], 'Lasercutter'],
  vinylcutter: [['Vinylcutter'], 'Vinyl Cutting'],
  minimill: [['Minimill'], 'MechanicalStuff'],
  drehbank: [['Lathe'], 'MechanicalStuff'],
  'eufymake-e1': [['Eufymake UV'], 'UV Printer'],
  'epson-sc-f100': [['Sublimation Print'], 'Sublimation'],
  'brother-pr1055x': [['Brother Entrepreneur Pro X'], 'Embroidery Maschine'],
  siebdruck: [['Screen printing'], 'ScreenPrinting'],
};
const FDM = 'FDM 3D Printer';

export const devices: Device[] = sample.devices.map(({ slug, name }) => ({ id: slug, name }));
export const initialMachines: Machine[] = [
  ...Object.entries(WORKSHOP).flatMap(([device, [names, process]]) => names.map((name) => ({ name, process, device }))),
  { name: 'Example: third X1C', process: FDM, device: '' },
].sort((a, b) => a.name.localeCompare(b.name));

type RawArticle = [string, string | null, string | null, string | null, string | null, number];
const rawArticles = sample.articles as RawArticle[];
export const articles: Article[] = rawArticles
  .map(([type, color, hex, variant, own, stock], index) => ({ id: `a${index}`, type, color, hex, variant, own: color ? null : own, inStock: stock === 1 }));
/** German names of the colours, each once. Today they are typed per article. */
export const initialColorNames: Record<string, string> = Object.fromEntries(rawArticles.filter((row) => row[1] && row[4]).map((row) => [row[1]!.toLowerCase(), row[4]!]));

const type = (name: string, de: string, kind: MaterialType['kind'], process: string | null, shown = true): MaterialType => ({
  name, de, kind, process, shown,
  variants: [...new Set(rawArticles.filter((row) => row[0] === name && row[3]).map((row) => row[3]!))].map((variant) => ({ name: variant, de: '' })),
});
export const initialTypes: MaterialType[] = [
  type('PLA', '', 'Filament', FDM),
  type('PETG', '', 'Filament', FDM),
  type('ABS', '', 'Filament', FDM),
  type('TPU', '', 'Filament', FDM),
  type('PA6', '', 'Filament', FDM),
  type('PVA', '', 'Filament', FDM),
  type('Support', 'Stützmaterial', 'Filament', FDM),
  type('Vinyl', 'Folie', 'Consumable', 'Vinyl Cutting'),
  type('Sublimation', 'Rohlinge und Papier', 'Consumable', 'Sublimation'),
  type('UV Film', 'UV-Film', 'Consumable', 'UV Printer'),
  type('UV Sticker', 'UV-Aufkleber', 'Consumable', 'UV Printer'),
  type('UV Ink', '', 'Consumable', 'UV Printer', false),
  type('Bicycle Chains', 'Ketten', 'Part', null),
  type('Bicycle tubes', 'Schläuche', 'Part', null),
];

export const POST_COLORS = [
  { name: 'Purple', hex: '#be95ff' },
  { name: 'Yellow', hex: '#f1c21b' },
  { name: 'Orange', hex: '#ff832b' },
  { name: 'Teal', hex: '#3ddbd9' },
];
const none: Text = { de: '', en: '' };
/** Banners that Core writes from the breaks of the Open Days and from events with a public page. */
export type AutoBanner = { id: string; source: 'breaks' | 'events'; name: string; when: string; appears: string | null; title: string; text: string };
export const autoBanners: AutoBanner[] = [
  { id: 'b1', source: 'breaks', name: 'Christmas break', when: '24 Dec – 6 Jan', appears: null, title: 'Wir machen Pause von 24. Dezember bis 6. Jänner', text: 'Der nächste Open Day danach ist am Donnerstag, 7. Jänner.' },
  { id: 'b2', source: 'breaks', name: 'Semester break', when: '1 – 28 Feb', appears: '25 Jan', title: 'Wir machen Pause von 1. bis 28. Februar', text: '' },
  { id: 'e1', source: 'events', name: 'Neujahrslöten', when: '30 Dec, 17:00', appears: null, title: 'Neujahrslöten am Mittwoch, 30. Dezember', text: '17 bis 20 Uhr. Mehr dazu und Anmeldung' },
  { id: 'e2', source: 'events', name: 'Reparaturabend', when: '15 Jan, 18:00', appears: '8 Jan', title: 'Reparaturabend am Freitag, 15. Jänner', text: '18 bis 21 Uhr. Mehr dazu und Anmeldung' },
];
export const initialNews: News[] = [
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

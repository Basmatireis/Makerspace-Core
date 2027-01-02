// PROTOTYPE: what a report is made of, its formats and the templates that come with the app.
import type { Lang } from './words';

export type BlockType = 'title' | 'heading' | 'text' | 'summary' | 'figures' | 'chart' | 'divider' | 'break';
export type Block = {
  id: string; type: BlockType; width: 1 | 0.5 | 0.33; text: string;
  /** Of a title: across the whole width of the page, in colour. */ cover: boolean;
  measures: string[]; /** Which picture of the tabs, as "tab/figure". */ picture: string; asTable: boolean; limit: number; compare: boolean; size: 's' | 'm' | 'l' | 'fill';
};
export type Format = { id: string; label: string; note: string; width: number; height: number; /** Width of the picture in pixels. */ pixels: number; /** Size of the PDF page, where it differs from the drawing. */ print?: [number, number]; margin: number; text: number };
export type Doc = { format: string; lang: Lang; dark: boolean; footer: boolean; blocks: Block[] };
export type Template = { id: string; name: string; note?: string; doc: Doc; builtin?: boolean };

// Drawn in CSS pixels; a slide is drawn at half its size, so that text stays readable on a screen.
export const FORMATS: Format[] = [
  { id: 'a4', label: 'A4 portrait', note: '210 × 297 mm', width: 794, height: 1123, pixels: 2480, margin: 56, text: 14 },
  { id: 'a4l', label: 'A4 landscape', note: '297 × 210 mm', width: 1123, height: 794, pixels: 3508, margin: 56, text: 14 },
  { id: 'a3', label: 'A3 poster', note: '297 × 420 mm', width: 794, height: 1123, pixels: 3508, print: [1123, 1587], margin: 56, text: 14 },
  { id: 'slide', label: 'Slide 16:9', note: '1920 × 1080 px', width: 960, height: 540, pixels: 1920, margin: 44, text: 15 },
  { id: 'square', label: 'Square 1:1', note: '1080 × 1080 px', width: 540, height: 540, pixels: 1080, margin: 36, text: 14 },
  { id: 'story', label: 'Story 9:16', note: '1080 × 1920 px', width: 540, height: 960, pixels: 1080, margin: 40, text: 16 },
];
export const formatOf = (id: string) => FORMATS.find((item) => item.id === id) ?? FORMATS[0];
/** The pictures of the tabs. `rows`: one line per machine or material, so it can be cut short. `plain`: its table would say nothing more. */
export type Picture = { id: string; group: string; label: string; rows?: boolean; plain?: boolean };
const of = (tab: string, group: string, items: [figure: string, label: string, kind?: 'rows' | 'plain'][]): Picture[] => items.map(([figure, label, kind]) => ({ id: `${tab}/${figure}`, group, label, rows: kind === 'rows', plain: kind === 'plain' }));
export const PICTURES: Picture[] = [
  ...of('visitors', 'Visitors', [['visits', 'Visits over time'], ['each', 'Each open day'], ['day', 'Visits by weekday', 'rows'], ['hour', 'People by weekday and hour', 'plain'], ['shift', 'Visitors per person on shift', 'plain'], ['trained', 'Trained people who used it']]),
  ...of('machines', 'Machines', [['hours', 'Running time', 'rows'], ['open', 'An average open day', 'rows'], ['clock', 'Running by weekday and hour', 'plain'], ['timeline', 'Timeline of the last week', 'plain'], ['out', 'Days out of order', 'rows'], ['free', 'No printer free', 'plain']]),
  ...of('jobs', 'Jobs', [['jobs', 'Jobs over time'], ['people', 'People and pricing groups', 'rows'], ['length', 'Average length', 'rows'], ['price', 'Average price', 'rows'], ['failure', 'Failed jobs', 'rows']]),
  ...of('money', 'Money', [['flow', 'Income and expenses'], ['spent', 'What it was spent on'], ['articles', 'Income per article', 'rows'], ['machines', 'Income per machine'], ['groups', 'Income per pricing group'], ['open', 'Not paid yet']]),
  ...of('material', 'Material', [['used', 'Material used'], ['lost', 'Lost in failed jobs'], ['stock', 'How long the stock lasts', 'rows'], ['buy', 'What to buy', 'rows']]),
];
export const pictureOfId = (id: string) => PICTURES.find((item) => item.id === id);
export const BLOCKS: { id: BlockType; label: string }[] = [
  { id: 'title', label: 'Title with logo' }, { id: 'heading', label: 'Heading' }, { id: 'text', label: 'Text' }, { id: 'summary', label: 'Summary in words' }, { id: 'figures', label: 'Key figures' }, { id: 'chart', label: 'Picture' }, { id: 'divider', label: 'Line' }, { id: 'break', label: 'Page break' },
];
let made = 0;
export const newBlock = (type: BlockType, patch: Partial<Block> = {}): Block => ({
  id: `b${Date.now().toString(36)}${(made += 1)}`, type, width: 1, text: type === 'heading' ? 'Heading' : type === 'title' ? 'HTU Makerspace' : '', cover: false, measures: ['visitors', 'jobs', 'hours'], picture: 'visitors/visits', asTable: false, limit: 20, compare: true, size: 'm', ...patch,
});
export const VARIABLES: { id: string; label: string }[] = [
  { id: 'from', label: 'First day' }, { id: 'to', label: 'Last day' }, { id: 'open_days', label: 'Number of open days' }, { id: 'busiest_day', label: 'Busiest weekday' }, { id: 'busiest_day_visits', label: 'Visits on that weekday' }, { id: 'top_machine', label: 'Machine that ran longest' }, { id: 'top_machine_hours', label: 'Its hours' }, { id: 'no_printer_free', label: 'Time without a free printer' },
];


const title = (text: string, patch: Partial<Block> = {}) => newBlock('title', { text, cover: true, ...patch });
const heading = (text: string) => newBlock('heading', { text });
const picture = (id: string, patch: Partial<Block> = {}) => newBlock('chart', { picture: id, ...patch });
const figures = (measures: string[], patch: Partial<Block> = {}) => newBlock('figures', { measures, ...patch });
const next = () => newBlock('break');
const slide = (name: string, id: string, patch: Partial<Block> = {}) => [next(), heading(name), picture(id, { size: 'fill', ...patch })];
export const BUILTIN: Template[] = [
  { id: 't-semester', name: 'Semester report', note: 'Everything, for the HTU', builtin: true, doc: { format: 'a4', lang: 'de', dark: false, footer: true, blocks: [
    title('Bericht des HTU Makerspace'), newBlock('summary'), figures(['visitors', 'jobs', 'hours', 'people', 'failure', 'charged']), picture('visitors/visits', { size: 'fill' }), next(),
    heading('Besuche'), picture('visitors/hour', { size: 'l' }), picture('visitors/day'), picture('visitors/trained', { size: 'fill' }), next(),
    heading('Maschinen'), picture('machines/hours'), picture('machines/open'), next(),
    heading('Aufträge'), picture('jobs/price'), picture('jobs/failure'), next(),
    heading('Geld'), picture('money/flow', { size: 'l' }), picture('money/machines'), picture('money/spent', { size: 'fill' }), next(),
    heading('Lager'), picture('material/used', { size: 'm' }), picture('material/stock', { limit: 10 }),
  ] } },
  { id: 't-page', name: 'One page', note: 'The most important on one A4 page', builtin: true, doc: { format: 'a4', lang: 'de', dark: false, footer: false, blocks: [
    title('Unser Semester auf einen Blick'), figures(['visitors', 'jobs', 'hours']), picture('visitors/visits', { size: 's' }), picture('machines/hours', { limit: 5, size: 's' }), picture('money/flow', { width: 0.5, size: 'fill' }), picture('material/used', { width: 0.5, size: 'fill' }),
  ] } },
  { id: 't-slides', name: 'Slides for a meeting', note: 'Eight slides, 16:9', builtin: true, doc: { format: 'slide', lang: 'de', dark: false, footer: true, blocks: [
    title('Das Semester im Makerspace', { size: 'fill' }), next(), heading('Kurz gesagt'), figures(['visitors', 'jobs', 'hours']), newBlock('summary'),
    ...slide('Besuche', 'visitors/visits'), ...slide('Wann viel los ist', 'visitors/hour'), ...slide('Maschinen', 'machines/hours', { limit: 7 }), ...slide('Fehlgeschlagene Aufträge', 'jobs/failure', { limit: 7 }), ...slide('Geld', 'money/flow'), ...slide('Lager', 'material/stock', { limit: 7 }),
  ] } },
  { id: 't-post', name: 'Post for social media', note: 'Square picture', builtin: true, doc: { format: 'square', lang: 'de', dark: true, footer: false, blocks: [
    newBlock('title', { text: 'Unser Semester' }), figures(['visitors', 'jobs'], { compare: false }), picture('visitors/visits', { size: 'fill', compare: false }),
  ] } },
  { id: 't-story', name: 'Story', note: 'Tall picture for the phone', builtin: true, doc: { format: 'story', lang: 'de', dark: true, footer: false, blocks: [
    title('Unser Semester'), figures(['visitors', 'jobs', 'hours', 'people'], { compare: false }), picture('machines/hours', { limit: 4, size: 'fill', compare: false }),
  ] } },
];

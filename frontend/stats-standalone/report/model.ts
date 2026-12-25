// PROTOTYPE: what a report is made of, its formats and the templates that come with the app.
import type { View } from '../store';
import type { Lang } from './words';

export type BlockType = 'title' | 'heading' | 'text' | 'figures' | 'chart' | 'ranking' | 'table' | 'divider' | 'break';
export type Block = {
  id: string; type: BlockType; width: 1 | 0.5 | 0.33; text: string;
  measures: string[]; measure: string; by: string; over: View['over']; limit: number; compare: boolean; size: 's' | 'm' | 'l' | 'fill';
};
export type Format = { id: string; label: string; note: string; width: number; height: number; /** Width of the picture in pixels. */ pixels: number; /** Size of the PDF page, where it differs from the drawing. */ print?: [number, number]; margin: number; text: number };
export type Doc = { format: string; lang: Lang; dark: boolean; footer: boolean; blocks: Block[] };
export type Template = { id: string; name: string; doc: Doc; builtin?: boolean };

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
export const BLOCKS: { id: BlockType; label: string }[] = [
  { id: 'title', label: 'Title with logo' }, { id: 'heading', label: 'Heading' }, { id: 'text', label: 'Text' }, { id: 'figures', label: 'Key figures' }, { id: 'chart', label: 'Chart' }, { id: 'ranking', label: 'Ranking' }, { id: 'table', label: 'Table' }, { id: 'divider', label: 'Line' }, { id: 'break', label: 'Page break' },
];
let made = 0;
export const newBlock = (type: BlockType, patch: Partial<Block> = {}): Block => ({
  id: `b${Date.now().toString(36)}${(made += 1)}`, type, width: 1, text: type === 'heading' ? 'Heading' : type === 'title' ? 'HTU Makerspace' : '', measures: type === 'table' ? ['jobs', 'hours'] : ['visitors', 'jobs', 'hours'], measure: type === 'ranking' ? 'hours' : 'visitors', by: type === 'ranking' || type === 'table' ? 'machine' : 'none', over: type === 'ranking' ? 'total' : 'time', limit: 8, compare: true, size: 'm', ...patch,
});
export const VARIABLES: { id: string; label: string }[] = [
  { id: 'from', label: 'First day' }, { id: 'to', label: 'Last day' }, { id: 'open_days', label: 'Number of open days' }, { id: 'busiest_day', label: 'Busiest weekday' }, { id: 'busiest_day_visits', label: 'Visits on that weekday' }, { id: 'top_machine', label: 'Machine that ran longest' }, { id: 'top_machine_hours', label: 'Its hours' }, { id: 'no_printer_free', label: 'Time without a free printer' },
];

const semester = (lang: Lang): Block[] => { const de = lang === 'de'; return [
  newBlock('title', { text: de ? 'Bericht des HTU Makerspace' : 'HTU Makerspace report' }),
  newBlock('figures', { measures: ['visitors', 'jobs', 'hours', 'failure', 'charged', 'left'] }),
  newBlock('heading', { text: de ? 'Besuche und Open Days' : 'Visits and open days' }),
  newBlock('text', { text: de ? 'An {{open_days}} Open Days gab es {{visitors}} Besuche. Am meisten los war am {{busiest_day}} mit {{busiest_day_visits}} Besuchen pro Tag.' : 'There were {{visitors}} visits on {{open_days}} open days. {{busiest_day}} was the busiest day with {{busiest_day_visits}} visits.' }),
  newBlock('chart', { measure: 'visitors' }),
  newBlock('heading', { text: de ? 'Maschinen' : 'Machines' }),
  newBlock('text', { text: de ? 'Am längsten lief {{top_machine}} mit {{top_machine_hours}}. In {{no_printer_free}} der Öffnungszeit war kein 3D-Drucker frei.' : '{{top_machine}} ran longest with {{top_machine_hours}}. No 3D printer was free {{no_printer_free}} of the time we were open.' }),
  newBlock('ranking', { measure: 'hours', by: 'machine', width: 0.5 }), newBlock('ranking', { measure: 'jobs', by: 'process', width: 0.5 }),
  newBlock('heading', { text: de ? 'Geld' : 'Money' }),
  newBlock('text', { text: de ? 'Für Aufträge wurden {{charged}} verrechnet. Das Material dafür hat {{cost}} gekostet, {{left}} sind übrig geblieben.' : 'We charged {{charged}} for jobs. Their material cost {{cost}}, which leaves {{left}}.' }),
  newBlock('table', { by: 'group', measures: ['jobs', 'charged', 'left'] }),
]; };
export const BUILTIN: Template[] = [
  { id: 't-de', name: 'Semester report, German', builtin: true, doc: { format: 'a4', lang: 'de', dark: false, footer: true, blocks: semester('de') } },
  { id: 't-en', name: 'Semester report, English', builtin: true, doc: { format: 'a4', lang: 'en', dark: false, footer: true, blocks: semester('en') } },
  { id: 't-slides', name: 'Slides for a meeting', builtin: true, doc: { format: 'slide', lang: 'de', dark: false, footer: true, blocks: [
    newBlock('title', { text: 'Das Semester im Makerspace' }), newBlock('figures', { measures: ['visitors', 'jobs', 'hours'] }), newBlock('chart', { measure: 'visitors', size: 'fill' }), newBlock('break'),
    newBlock('heading', { text: 'Was die Maschinen gemacht haben' }), newBlock('chart', { measure: 'hours', by: 'process', width: 0.5, size: 'l' }), newBlock('ranking', { measure: 'hours', by: 'machine', width: 0.5, limit: 6 }), newBlock('break'),
    newBlock('heading', { text: 'Geld' }), newBlock('figures', { measures: ['charged', 'cost', 'left'] }), newBlock('chart', { measure: 'charged', by: 'group', size: 'fill' }),
  ] } },
  { id: 't-post', name: 'Post for social media', builtin: true, doc: { format: 'square', lang: 'de', dark: true, footer: false, blocks: [
    newBlock('title', { text: 'Unser Semester' }), newBlock('figures', { measures: ['visitors', 'jobs'], compare: false }), newBlock('chart', { measure: 'jobs', size: 'fill', compare: false }),
  ] } },
];

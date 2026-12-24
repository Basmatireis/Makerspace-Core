export type Place = 'website' | 'screens' | 'kiosk' | 'app';
export type Text = { de: string; en: string };
export type Lang = 'de' | 'en';
export type Announcement = {
  id: string;
  title: Text;
  text: Text;
  link: string;
  important: boolean;
  places: Place[];
  /** Empty: every screen */
  screens: string[];
  roles: string[];
  /** datetime-local values; an empty end runs until it is stopped */
  from: string;
  until: string;
};
export const PLACES: { id: Place; label: string }[] = [
  { id: 'website', label: 'Website' },
  { id: 'screens', label: 'Screens' },
  { id: 'kiosk', label: 'Kiosk' },
  { id: 'app', label: 'App' },
];
export const SCREENS = ['Entrance', 'Workshop', 'Window'];
export const ROLES = ['Supervisor', 'Trainee', 'Visitor'];
export const NOW = '2026-12-28T16:30';

export const initial: Announcement[] = [
  { id: 'a1', title: { de: 'Heute nur bis 18 Uhr offen', en: 'Open only until 6 pm today' }, text: { de: 'Morgen sind wir wieder wie gewohnt da.', en: 'We are back as usual tomorrow.' }, link: '', important: true, places: ['website', 'screens', 'kiosk'], screens: [], roles: [], from: '2026-12-28T12:00', until: '2026-12-28T18:00' },
  { id: 'a2', title: { de: 'Lasercutter in Wartung', en: 'Laser cutter under maintenance' }, text: { de: 'Voraussichtlich ab Mittwoch läuft er wieder.', en: 'It should be back on Wednesday.' }, link: '', important: false, places: ['screens', 'kiosk', 'app'], screens: ['Workshop'], roles: ['Supervisor', 'Trainee'], from: '2026-12-27T09:00', until: '2026-12-30T12:00' },
  { id: 'a3', title: { de: 'Neue Laborordnung ab Jänner', en: 'New Lab Rules from January' }, text: { de: 'Bitte vor dem nächsten Dienst lesen.', en: 'Please read them before your next shift.' }, link: '/lab-rules', important: false, places: ['app'], screens: [], roles: ['Supervisor', 'Trainee'], from: '2027-01-02T08:00', until: '2027-01-31T20:00' },
  { id: 'a4', title: { de: 'Danke für die Filamentspenden', en: 'Thank you for the filament' }, text: { de: '', en: '' }, link: '', important: false, places: ['screens'], screens: [], roles: [], from: '2026-12-10T10:00', until: '2026-12-20T20:00' },
];
export type Source = 'breaks' | 'events';
export const AUTO: { id: string; source: Source; title: string; text: string; from: string; until: string }[] = [
  { id: 'b1', source: 'breaks', title: 'Wir machen Pause bis 6. Jänner', text: 'Der nächste Open Day ist am Donnerstag, 7. Jänner.', from: '2026-12-17T00:00', until: '2027-01-06T23:59' },
  { id: 'e1', source: 'events', title: 'Reparaturabend am Freitag, 15. Jänner', text: '18 bis 21 Uhr.', from: '2027-01-08T00:00', until: '2027-01-15T21:00' },
];
export type Status = 'live' | 'planned' | 'ended';
export const statusOf = (item: { from: string; until: string }): Status =>
  item.from > NOW ? 'planned' : item.until && item.until <= NOW ? 'ended' : 'live';
const day = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const time = (value: string) => value.slice(11);
export function when({ from, until }: { from: string; until: string }) {
  if (!until) return `Since ${day(from)}, until stopped`;
  if (from.slice(0, 10) === until.slice(0, 10)) return `${day(from)}, ${time(from)} – ${time(until)}`;
  return `${day(from)} – ${day(until)}`;
}
export const say = (value: Text, lang: Lang) => (lang === 'en' && value.en.trim() ? value.en : value.de);

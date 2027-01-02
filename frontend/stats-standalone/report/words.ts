// PROTOTYPE: the words of a report in German; the app itself stays English.
export type Lang = 'de' | 'en';
const DE: Record<string, string> = {
  Visits: 'Besuche', Jobs: 'Aufträge', 'Machine hours': 'Maschinenstunden', 'Failed jobs': 'Fehlgeschlagen', Charged: 'Verrechnet', 'Left after material': 'Übrig nach Material', 'Material cost': 'Materialkosten', 'Material lost': 'Verlorenes Material', 'People with a job': 'Personen mit Auftrag', 'Average price': 'Durchschnittspreis', 'Average length': 'Durchschnittliche Dauer', 'Charged per machine hour': 'Verrechnet pro Maschinenstunde', 'People in the lab': 'Personen im Lab',
  Machine: 'Maschine', Process: 'Verfahren', 'Pricing group': 'Preisgruppe', Outcome: 'Ergebnis', 'Failure reason': 'Fehlergrund', Weekday: 'Wochentag', 'Hour started': 'Startzeit', Week: 'Woche', Month: 'Monat', Day: 'Tag', by: 'nach', machine: 'Maschine', process: 'Verfahren', material: 'Material', 'pricing group': 'Preisgruppe', outcome: 'Ergebnis', 'failure reason': 'Fehlergrund', weekday: 'Wochentag', 'hour started': 'Startzeit', 'over time': 'im Zeitverlauf', 'by weekday': 'pro Wochentag', 'by hour started': 'pro Startzeit',
  Monday: 'Montag', Tuesday: 'Dienstag', Wednesday: 'Mittwoch', Thursday: 'Donnerstag', Friday: 'Freitag', Saturday: 'Samstag', Sunday: 'Sonntag',
  Students: 'Studierende', 'HTU groups': 'HTU-Gruppen', 'University staff': 'Uni-Personal', External: 'Externe', Successful: 'Erfolgreich', Failed: 'Fehlgeschlagen', Cancelled: 'Abgebrochen', 'Did not fail': 'Nicht fehlgeschlagen', Other: 'Andere', All: 'Alle',
  '3D printing': '3D-Druck', 'Laser cutting': 'Lasercutten', 'Vinyl cutting': 'Folienplotten', Embroidery: 'Sticken', Metalwork: 'Metallbearbeitung', 'UV printing': 'UV-Druck',
  'Came off the plate': 'Von der Platte gelöst', 'Filament ran out': 'Filament leer', 'Nozzle clogged': 'Düse verstopft', 'AMS jam': 'AMS-Stau', 'Not cut through': 'Nicht durchgeschnitten', 'Wrong material setting': 'Falsche Materialeinstellung', 'Without material': 'Ohne Material', 'Key figures': 'Kennzahlen',
  'A year earlier': 'Ein Jahr davor', 'The period before': 'Zeitraum davor', 'About the same': 'etwa gleich', New: 'neu', Event: 'Event', 'Nothing in this period.': 'Nichts in diesem Zeitraum.',
  'Christmas break': 'Weihnachtsferien', 'Easter break': 'Osterferien', 'Summer break': 'Sommerferien', 'Semester break': 'Semesterferien',
};
const MONTHS: Record<string, string> = { Jan: 'Jän', Mar: 'Mär', May: 'Mai', Oct: 'Okt', Dec: 'Dez' };
export const wordsOf = (lang: Lang) => (text: string) => (lang === 'en' ? text : DE[text] ?? text.replace(/\b(Jan|Mar|May|Oct|Dec)\b/g, (name) => MONTHS[name]));
/** "€1,234.50" becomes "1.234,50 €". */
export const numberOf = (lang: Lang) => (text: string) => {
  if (lang === 'en') return text;
  const swapped = text.replace(/[.,]/g, (sign) => (sign === ',' ? '.' : ',')).replace(/ points?$/, (word) => (word === ' point' ? ' Punkt' : ' Punkte'));
  return swapped.includes('€') ? `${swapped.replace('€', '')} €` : swapped;
};
export const dateOf = (lang: Lang, day: string) => new Intl.DateTimeFormat(lang === 'de' ? 'de-AT' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

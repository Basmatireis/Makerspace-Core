import type { SignagePosterText, SignagePosterWidget } from '../../../../api/generated/models';
import type { WallTime } from '../dates';

// The poster's fixed words and its dates, times and durations in German and English.

export type Language = 'de' | 'en';

/** Every language the poster can show; texts keep one size across them. */
export const languagesOf = (widget: Pick<SignagePosterWidget, 'languages'>): readonly Language[] =>
  widget.languages === 'both' ? ['de', 'en'] : [widget.languages];

/** A configured text; a language that was left empty shows the other one. */
export const textIn = (text: SignagePosterText, language: Language) =>
  text[language].trim() || text[language === 'de' ? 'en' : 'de'].trim();
export const linesIn = (text: SignagePosterText, language: Language) => textIn(text, language).split('\n');

type Words = {
  /** From Monday to Sunday, as calendar heads. */
  columns: readonly string[];
  /** From Sunday to Saturday. */
  weekdays: readonly string[];
  months: readonly string[];
  shortMonths: readonly string[];
  live: string;
  nextOpenDay: string;
  openDay: string;
  openNow: string;
  today: string;
  noOpenDay: string;
  datesFollow: string;
  until: (time: string) => string;
  then: (dates: readonly string[]) => string;
  next: (date: string, hours: string) => string;
  doneAt: (time: string) => string;
  left: (duration: string) => string;
  printTime: (duration: string) => string;
};

export const WORDS: Record<Language, Words> = {
  de: {
    columns: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
    weekdays: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
    months: [
      'Jänner',
      'Februar',
      'März',
      'April',
      'Mai',
      'Juni',
      'Juli',
      'August',
      'September',
      'Oktober',
      'November',
      'Dezember',
    ],
    shortMonths: ['Jän', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
    live: 'Live',
    nextOpenDay: 'Nächster Open Day',
    openDay: 'Open Day',
    openNow: 'Jetzt offen',
    today: 'Heute',
    noOpenDay: 'Bald wieder',
    datesFollow: 'Neue Termine folgen.',
    until: (time) => `bis ${time}`,
    then: (dates) => `Danach: ${dates.join(' und ')}`,
    next: (date, hours) => `Nächster: ${date}, ${hours}`,
    doneAt: (time) => `Fertig um ${time}`,
    left: (duration) => `noch ${duration}`,
    printTime: (duration) => `Druckzeit ${duration}`,
  },
  en: {
    columns: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sa', 'Su'],
    weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    months: [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ],
    shortMonths: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    live: 'Live',
    nextOpenDay: 'Next open day',
    openDay: 'Open day',
    openNow: 'Open now',
    today: 'Today',
    noOpenDay: 'Back soon',
    datesFollow: 'New dates coming up.',
    until: (time) => `until ${time}`,
    then: (dates) => `Then: ${dates.join(' and ')}`,
    next: (date, hours) => `Next: ${date}, ${hours}`,
    doneAt: (time) => `Done at ${time}`,
    left: (duration) => `${duration} left`,
    printTime: (duration) => `Print time ${duration}`,
  },
};

const pad = (value: number) => String(value).padStart(2, '0');
type Clock = Pick<WallTime, 'hour' | 'minute'>;
type Day = Pick<WallTime, 'weekday' | 'day' | 'month'>;

export const clockText = ({ hour, minute }: Clock) => `${pad(hour)}:${pad(minute)}`;
/** "16" or "16:30". */
export const hourText = ({ hour, minute }: Clock) => (minute === 0 ? String(hour) : `${hour}:${pad(minute)}`);
/** "19 Uhr", in English "19:00". */
export const timeText = (time: Clock, language: Language) =>
  language === 'de' ? `${hourText(time)} Uhr` : clockText(time);
/** "16–19 Uhr", in English "16:00–19:00". */
export const hoursText = (start: Clock, end: Clock, language: Language) =>
  language === 'de' ? `${hourText(start)}–${hourText(end)} Uhr` : `${clockText(start)}–${clockText(end)}`;

/** The day in the column: "Mi 23.12.", in English "Wed 23/12". */
export const tagText = ({ weekday, day, month }: Day, language: Language) =>
  `${WORDS[language].weekdays[weekday]} ${language === 'de' ? `${day}.${month + 1}.` : `${day}/${month + 1}`}`;
/** "Do 7. Jän", in English "Thu 7 Jan". */
export const headlineDate = ({ weekday, day, month }: Day, language: Language) =>
  `${WORDS[language].weekdays[weekday]} ${day}${language === 'de' ? '.' : ''} ${WORDS[language].shortMonths[month]}`;
/** "Di 12.1.", in English "Tue 12 Jan". */
export const shortDate = (time: Day, language: Language) =>
  language === 'de' ? tagText(time, language) : headlineDate(time, language);
/** "22. Dezember", in English "22 December". */
export const longDate = ({ day, month }: Day, language: Language) =>
  `${day}${language === 'de' ? '.' : ''} ${WORDS[language].months[month]}`;

/** "6 h 12 min", "3 h 05 min" or "12 min". */
export function durationText(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  return hours === 0 ? `${total} min` : `${hours} h ${pad(total % 60)} min`;
}
/** The running print time: "6:12 h". */
export const counterText = (minutes: number) => `${Math.floor(minutes / 60)}:${pad(Math.floor(minutes % 60))} h`;

/** English names of the Austrian public holidays; the calendar delivers the German ones. Others stay as they are. */
const HOLIDAYS_EN: Record<string, string> = {
  Neujahr: 'New Year',
  'Heilige Drei Könige': 'Epiphany',
  Ostermontag: 'Easter Monday',
  Staatsfeiertag: 'Labour Day',
  'Christi Himmelfahrt': 'Ascension Day',
  Pfingstmontag: 'Whit Monday',
  Fronleichnam: 'Corpus Christi',
  'Mariä Himmelfahrt': 'Assumption Day',
  Nationalfeiertag: 'National Day',
  Allerheiligen: 'All Saints',
  'Mariä Empfängnis': 'Immaculate Conception',
  Christtag: 'Christmas',
  Stefanitag: 'St Stephen',
};
export const holidayName = (name: string, language: Language) =>
  language === 'en' ? (HOLIDAYS_EN[name] ?? name) : name;

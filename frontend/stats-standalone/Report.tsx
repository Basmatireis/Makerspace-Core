import { useState } from 'react';
import { Button, Checkbox, CheckboxGroup, ContentSwitcher, Switch, TextArea } from '@carbon/react';
import { DocumentPdf } from '@carbon/icons-react';
import { useNotify } from '../src/app/toasts';
import { MACHINES } from './data';
import { bucketsOf, dimension, measure, printersAtOnce, split, sum, WEEKDAYS, within } from './compute';
import { Columns } from './charts';
import { useStats } from './store';
import logo from '../public/brand/htumkr-symbol.png';

type Lang = 'de' | 'en';
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const NAMES: Record<Lang, Record<string, string>> = {
  de: { visitors: 'Besuche', jobs: 'Aufträge', hours: 'Maschinenstunden', failure: 'Fehlgeschlagen', charged: 'Verrechnet', left: 'Übrig nach Material' },
  en: { visitors: 'Visits', jobs: 'Jobs', hours: 'Machine hours', failure: 'Failed jobs', charged: 'Charged', left: 'Left after material' },
};
const SECTIONS = [['glance', 'Key figures'], ['visits', 'Visits and open days'], ['machines', 'Machines'], ['money', 'Money']] as const;

/** A finished report that writes itself from the same numbers; only the foreword is typed. */
export function Report() {
  const { now, then, range, compare } = useStats(); const notify = useNotify();
  const [lang, setLang] = useState<Lang>('de'); const [on, setOn] = useState<string[]>(SECTIONS.map(([id]) => id)); const [words, setWords] = useState('');
  const de = lang === 'de'; const locale = de ? 'de-AT' : 'en-GB';
  const number = (value: number, digits = 0) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value);
  const money = (value: number) => (de ? `${number(value)} €` : `€${number(value)}`);
  const show = (id: string, value: number) => (id === 'charged' || id === 'left' ? money(value) : id === 'failure' ? `${number(value, 1)} %` : id === 'hours' ? `${number(value)} h` : number(value));
  const date = (day: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
  const versus = (id: string) => {
    if (!then) return '';
    const a = measure(id).value(now); const b = measure(id).value(then); if (!b) return '';
    if (id === 'failure') return `${de ? 'zuvor' : 'before'} ${number(b, 1)} %`;
    const change = ((a - b) / Math.abs(b)) * 100; return `${change < 0 ? '−' : '+'}${number(Math.abs(change))} %`;
  };
  const months = bucketsOf(range, 'month'); const month = (key: string) => new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(`${key}-01T12:00:00Z`));
  const weekday = split(now, dimension('weekday'), measure('visitors')).sort((a, b) => b.value / b.data.days.length - a.value / a.data.days.length)[0];
  const day = weekday ? (de ? DAYS : WEEKDAYS)[Number(weekday.key)] : ''; const perDay = weekday ? weekday.value / weekday.data.days.length : 0;
  const ran = split(now, dimension('machine'), measure('hours')); const printers = printersAtOnce(now);
  const groups = split(now, dimension('group'), measure('charged')).sort((a, b) => b.value - a.value); const charged = measure('charged').value(now);
  const GROUP: Record<string, string> = de ? { Students: 'Studierende', 'HTU groups': 'HTU-Gruppen', 'University staff': 'Uni-Personal', External: 'Externe' } : {};
  const chart = (id: string) => <Columns label={NAMES[lang][id]} labels={months.map((item) => month(item.key))} series={[{ name: NAMES[lang][id], values: months.map((item) => measure(id).value(within(now, item))) }]} format={(value) => show(id, value)} height={190} />;
  return (
    <div className="st-report">
      <div className="st-report__side">
        <ContentSwitcher size="md" selectedIndex={de ? 0 : 1} onChange={({ name }) => setLang(name as Lang)}><Switch name="de" text="Deutsch" /><Switch name="en" text="English" /></ContentSwitcher>
        <CheckboxGroup legendText="Contents">{SECTIONS.map(([id, label]) => <Checkbox key={id} id={`rp-${id}`} labelText={label} checked={on.includes(id)} onChange={(_event, { checked }) => setOn((old) => (checked ? [...old, id] : old.filter((item) => item !== id)))} />)}</CheckboxGroup>
        <TextArea id="rp-words" labelText="Foreword (optional)" rows={5} value={words} onChange={(event) => setWords(event.target.value)} />
        <Button renderIcon={DocumentPdf} onClick={() => notify({ kind: 'info', title: 'In the app, this downloads the PDF' })}>Download PDF</Button>
      </div>
      <article className="st-paper" lang={lang}>
        <header><img src={logo} alt="" /><div><h2>{de ? 'Bericht des HTU Makerspace' : 'HTU Makerspace report'}</h2><p>{date(range.from)} {de ? 'bis' : 'to'} {date(range.to)}{then && (compare === 'year' ? (de ? ', Vergleich mit dem Vorjahr' : ', compared with a year earlier') : (de ? ', Vergleich mit dem Zeitraum davor' : ', compared with the period before'))}</p></div></header>
        {words && <p className="st-paper__words">{words}</p>}
        {on.includes('glance') && <dl>{['visitors', 'jobs', 'hours', 'failure', 'charged', 'left'].map((id) => <div key={id}><dt>{NAMES[lang][id]}</dt><dd>{show(id, measure(id).value(now))}</dd><dd>{versus(id)}</dd></div>)}</dl>}
        {on.includes('visits') && <section><h3>{de ? 'Besuche und Open Days' : 'Visits and open days'}</h3>
          <p>{de ? `An ${now.days.length} Open Days gab es ${number(measure('visitors').value(now))} Besuche.` : `There were ${number(measure('visitors').value(now))} visits on ${now.days.length} open days.`}{weekday && (de ? ` Am meisten los war am ${day} mit ${number(perDay)} Besuchen pro Tag.` : ` ${day} was the busiest day with ${number(perDay)} visits.`)}</p>{chart('visitors')}</section>}
        {on.includes('machines') && <section><h3>{de ? 'Maschinen' : 'Machines'}</h3>
          <p>{ran[0] && (de ? `Am längsten lief der ${ran[0].name} mit ${number(ran[0].value)} Stunden. In ${number(printers.noneFree)} % der Öffnungszeit war kein 3D-Drucker frei.` : `${ran[0].name} ran longest with ${number(ran[0].value)} hours. No 3D printer was free ${number(printers.noneFree)} % of the time we were open.`)}</p>
          <table><thead><tr><th>{de ? 'Maschine' : 'Machine'}</th><th>{NAMES[lang].jobs}</th><th>{de ? 'Stunden' : 'Hours'}</th></tr></thead><tbody>{ran.map((row) => <tr key={row.key}><td>{MACHINES.find((item) => item.id === row.key)?.name}</td><td>{number(row.data.jobs.length)}</td><td>{number(row.value)}</td></tr>)}</tbody></table></section>}
        {on.includes('money') && <section><h3>{de ? 'Geld' : 'Money'}</h3>
          <p>{de ? `Für Aufträge wurden ${money(charged)} verrechnet. Das Material dafür hat ${money(measure('cost').value(now))} gekostet, ${money(measure('left').value(now))} sind übrig geblieben.` : `We charged ${money(charged)} for jobs. Their material cost ${money(measure('cost').value(now))}, which leaves ${money(measure('left').value(now))}.`}</p>
          <table><thead><tr><th>{de ? 'Wer' : 'Who'}</th><th>{NAMES[lang].charged}</th><th>{de ? 'Anteil' : 'Share'}</th></tr></thead><tbody>{groups.map((row) => <tr key={row.key}><td>{GROUP[row.key] ?? row.name}</td><td>{money(row.value)}</td><td>{number((row.value / sum(groups.map((item) => item.value))) * 100)} %</td></tr>)}</tbody></table></section>}
      </article>
    </div>
  );
}

/* eslint-disable react-refresh/only-export-components -- the block and the data in it belong together */
import { memo, useMemo } from 'react';
import { change, comparable, dimension, isCounted, measure, percent, printersAtOnce, split, stocked } from '../compute';
import type { Data } from '../Board';
import { Jobs } from '../tabs/Jobs';
import { incomeOf, ledgerOf, spentOf } from '../ledger';
import { Machines } from '../tabs/Machines';
import { Material } from '../tabs/Material';
import { Money } from '../tabs/Money';
import { StatsContext, type Numbers, type State } from '../store';
import { Visitors } from '../tabs/Visitors';
import { ReportMode, type Mode } from './mode';
import type { Block } from './model';
import { dateOf, numberOf, wordsOf, type Lang } from './words';

const HEIGHT = { short: 180, normal: 230, tall: 320, page: 160 };
const TABS = { visitors: Visitors, machines: Machines, jobs: Jobs, money: Money, material: Material };
const sayIn = (lang: Lang) => {
  const t = wordsOf(lang);
  const n = numberOf(lang);
  return (text: string) => n(t(text));
};
const weekday = ({ now }: Numbers) =>
  split(now, dimension('weekday'), measure('visitors')).sort(
    (a, b) => b.value / b.data.days.length - a.value / a.data.days.length,
  )[0];
const top = ({ now }: Numbers, id: string) =>
  split(now, dimension('machine'), measure(id))
    .filter((part) => id !== 'failure' || part.data.jobs.filter(isCounted).length > 4)
    .sort((a, b) => b.value - a.value)[0];
export function fillIn(text: string, lang: Lang, stats: Numbers) {
  const say = sayIn(lang);
  const { now, range } = stats;
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, id: string) => {
    const values: Record<string, () => string> = {
      makerspace: () => stats.brand.name,
      from: () => dateOf(lang, range.from),
      to: () => dateOf(lang, range.to),
      open_days: () => String(now.days.length),
      busiest_day: () => say(weekday(stats)?.name ?? '–'),
      busiest_day_visits: () => {
        const day = weekday(stats);
        return day ? String(Math.round(day.value / day.data.days.length)) : '–';
      },
      top_machine: () => top(stats, 'hours')?.name ?? '–',
      top_machine_hours: () => say(measure('hours').format(top(stats, 'hours')?.value ?? 0)),
      no_printer_free: () => say(percent(printersAtOnce(now).noneFree)),
    };
    if (values[id]) return values[id]();
    const what = measure(id);
    return what.id === id ? say(what.format(what.value(now))) : all;
  });
}
/** The period in a few sentences, written from the numbers. */
export function summaryOf(lang: Lang, stats: Numbers): [name: string, text: string][] {
  const de = lang === 'de';
  const say = sayIn(lang);
  const { data, now, then, range, filter, compare } = stats;
  const text = (id: string) => say(measure(id).format(measure(id).value(now)));
  const result: [string, string][] = [];
  const moved = (id: string) => {
    if (!then || !comparable(measure(id), then)) return '';
    const move = change(measure(id), measure(id).value(now), measure(id).value(then));
    if (!move || move.tone === 'flat' || !/%/.test(move.text)) return '';
    const amount = say(move.text.replace(/^[+−-]/, ''));
    const versus =
      compare === 'year'
        ? de
          ? 'ein Jahr davor'
          : 'a year earlier'
        : de
          ? 'im Zeitraum davor'
          : 'in the period before';
    return de
      ? `, ${amount} ${move.difference > 0 ? 'mehr' : 'weniger'} als ${versus}`
      : `, ${amount} ${move.difference > 0 ? 'more' : 'less'} than ${versus}`;
  };
  if (now.days.length && stats.seesVisitors) {
    const day = weekday(stats);
    const visits = Math.round(day.value / day.data.days.length);
    result.push([
      de ? 'Besuche' : 'Visitors',
      de
        ? `${text('visitors')} Besuche an ${now.days.length} Open Days${moved('visitors')}. Am meisten los ist am ${say(day.name)} mit ${visits} Besuchen pro Tag.`
        : `${text('visitors')} visits on ${now.days.length} open days${moved('visitors')}. ${day.name} is the busiest day with ${visits} visits.`,
    ]);
  }
  const most = top(stats, 'hours');
  if (now.jobs.length && most) {
    const worst = top(stats, 'failure');
    const free = say(percent(printersAtOnce(now).noneFree));
    const ran = say(measure('hours').format(most.value));
    result.push([
      de ? 'Maschinen' : 'Machines',
      de
        ? `${text('hours')} Laufzeit${moved('hours')}. Am längsten lief ${most.name} mit ${ran}. In ${free} der Öffnungszeit war kein 3D-Drucker frei.`
        : `${text('hours')} of running time${moved('hours')}. ${most.name} ran longest with ${ran}. No 3D printer was free ${free} of the time we were open.`,
    ]);
    result.push([
      de ? 'Aufträge' : 'Jobs',
      `${de ? `${text('jobs')} Aufträge von ${text('people')} Personen${moved('jobs')}. ${text('failure')} sind fehlgeschlagen` : `${text('jobs')} jobs for ${text('people')} people${moved('jobs')}. ${text('failure')} failed`}${worst?.value ? `${de ? ', am öftesten bei' : ', most often on'} ${worst.name} (${say(percent(worst.value))})` : ''}.`,
    ]);
  }
  const ledger = ledgerOf(data, range, now.jobs, filter);
  const income = incomeOf(ledger);
  const spent = spentOf(ledger);
  const euros = (value: number) => say(measure('charged').format(Math.abs(value)));
  if (income || spent)
    result.push([
      de ? 'Geld' : 'Money',
      de
        ? `${euros(income)} eingenommen und ${euros(spent)} ausgegeben. Das sind ${euros(income - spent)} ${income >= spent ? 'Überschuss' : 'Minus'}.`
        : `${euros(income)} came in and ${euros(spent)} went out, ${euros(income - spent)} ${income >= spent ? 'more than we spent' : 'less than we spent'}.`,
    ]);
  const low = stocked(data, filter).filter((item) => item.weeks < 4.5);
  if (low.length)
    result.push([
      de ? 'Lager' : 'Stock',
      de
        ? `${low.length} ${low.length === 1 ? 'Artikel reicht' : 'Artikel reichen'} noch höchstens etwa 4 Wochen. Am knappsten ist ${low[0].name}.`
        : `${low.length} ${low.length === 1 ? 'article lasts' : 'articles last'} about 4 weeks or less. The shortest is ${low[0].name}.`,
    ]);
  return result;
}
type Rows = { title: string; head: string[]; rows: (string | number)[][] };
/** What a block says, as rows for the file. Pictures hand in theirs when they are drawn. */
export function rowsOf(block: Block, lang: Lang, stats: Numbers): Rows | null {
  const t = wordsOf(lang);
  const old = block.compare ? stats.then : null;
  if (block.type === 'figures')
    return {
      title: t('Key figures'),
      head: ['', '', ...(old ? [t(stats.compare === 'year' ? 'A year earlier' : 'The period before')] : [])],
      rows: block.measures.map((id) => [
        t(measure(id).label),
        measure(id).value(stats.now),
        ...(old ? [measure(id).value(old)] : []),
      ]),
    };
  return null;
}

const nowhere = () => undefined;
/** On a page of the report nothing can be changed. */
const FIXED = {
  set: nowhere,
  templates: [],
  reports: { locals: [], drafts: {}, open: '' },
  setReports: nowhere,
  addToReport: () => '',
};
/** A page of the tabs, of which only the picture is drawn. */
function TabPicture({
  block,
  lang,
  stats,
  collect,
}: {
  block: Block;
  lang: Lang;
  stats: Numbers;
  collect?: (id: string, rows: Rows) => void;
}) {
  const [tab, figure] = block.picture.split('/');
  const Tab =
    Object.hasOwn(TABS, tab) && (tab !== 'visitors' || stats.seesVisitors) ? TABS[tab as keyof typeof TABS] : null;
  const { id, text, asTable, limit, compare } = block;
  const value = useMemo<State>(
    () => ({ ...stats, ...(compare ? {} : { then: null, compare: 'none' as const }), ...FIXED }),
    [stats, compare],
  );
  const mode = useMemo<Mode>(() => {
    const say = sayIn(lang);
    const t = wordsOf(lang);
    return {
      say,
      title: text,
      asTable,
      limit,
      collect:
        collect &&
        ((title: string, data: Data) =>
          collect(id, {
            title,
            head: data.head.map(t),
            rows: data.rows.map((row) => row.map((cell) => (typeof cell === 'string' ? t(cell) : cell))),
          })),
    };
  }, [lang, text, asTable, limit, collect, id]);
  if (!Tab)
    return (
      <p className="rp-text">{lang === 'de' ? 'Dieses Bild ist nicht verfügbar.' : 'This picture is not available.'}</p>
    );
  return (
    <StatsContext.Provider value={value}>
      <ReportMode.Provider value={mode}>
        <Tab key={block.picture} figure={figure} go={nowhere} />
      </ReportMode.Provider>
    </StatsContext.Provider>
  );
}
export const BlockView = memo(function BlockView({
  block,
  lang,
  stats,
  collect,
}: {
  block: Block;
  lang: Lang;
  stats: Numbers;
  collect?: (id: string, rows: Rows) => void;
}) {
  const { now, then, range, filter } = stats;
  const say = sayIn(lang);
  const text = () => fillIn(block.text, lang, stats);
  if (block.type === 'title') {
    const only = Object.entries(filter).flatMap(([key, ids]) =>
      ids.map((id) => say(dimension(key).name(id, stats.data))),
    );
    return (
      <header className={`rp-title${block.cover ? ' rp-title--cover' : ''}`}>
        {stats.brand.logo && <img src={stats.brand.logo} alt="" />}
        <div>
          <h2>{text()}</h2>
          <p>
            {dateOf(lang, range.from)} {lang === 'de' ? 'bis' : 'to'} {dateOf(lang, range.to)}
            {only.length > 0 && `, ${lang === 'de' ? 'nur' : 'only'} ${only.join(', ')}`}
          </p>
        </div>
        {block.cover && (
          <i className="rp-title__line">
            <b />
            <b />
            <b />
          </i>
        )}
      </header>
    );
  }
  if (block.type === 'heading') return <h3 className="rp-heading">{text()}</h3>;
  if (block.type === 'text') return <p className="rp-text">{text() || 'Text'}</p>;
  if (block.type === 'divider') return <hr className="rp-line" />;
  if (block.type === 'break') return null;
  if (block.type === 'summary')
    return (
      <dl className="rp-summary">
        {summaryOf(lang, block.compare ? stats : { ...stats, then: null }).map(([name, line]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{line}</dd>
          </div>
        ))}
      </dl>
    );
  const measures = block.measures.filter((id) => stats.seesVisitors || measure(id).source !== 'days');
  if (block.type === 'figures')
    return (
      <dl
        className="rp-figures"
        style={{
          gridTemplateColumns: `repeat(${block.width !== 'full' ? Math.min(2, measures.length || 1) : measures.length === 4 ? 2 : Math.min(measures.length || 1, 3)}, minmax(0, 1fr))`,
        }}
      >
        {measures.map((id) => {
          const what = measure(id);
          const value = what.value(now);
          const move = then && comparable(what, then) && block.compare ? change(what, value, what.value(then)) : null;
          return (
            <div key={id}>
              <dt>{say(what.label)}</dt>
              <dd>{say(what.format(value))}</dd>
              {move && (
                <dd className={`rp-small is-${move.tone}`}>
                  {say(move.text)}
                  {move.tone !== 'flat' && /\d/.test(move.text) && (
                    <span>
                      {' '}
                      {stats.compare === 'year'
                        ? lang === 'de'
                          ? 'zum Vorjahr'
                          : 'on a year earlier'
                        : lang === 'de'
                          ? 'zum Zeitraum davor'
                          : 'on the period before'}
                    </span>
                  )}
                </dd>
              )}
            </div>
          );
        })}
      </dl>
    );
  return (
    <div
      className={`rp-picture${block.size === 'page' ? ' rp-picture--fill' : ''}`}
      style={{ '--h': `${HEIGHT[block.size]}px` } as React.CSSProperties}
    >
      <TabPicture block={block} lang={lang} stats={stats} collect={collect} />
    </div>
  );
});

/* eslint-disable react-refresh/only-export-components -- PROTOTYPE: the block and the data in it belong together */
import { change, dimension, measure, printersAtOnce, split } from '../compute';
import { answerOf, sentence, tableOf } from '../answer';
import { Columns, Legend } from '../charts';
import { useStats } from '../store';
import type { Block, Doc } from './model';
import { dateOf, numberOf, wordsOf, type Lang } from './words';
import logo from '../../public/brand/htumkr-symbol.png';

type Stats = ReturnType<typeof useStats>;
const HEIGHT = { s: 130, m: 190, l: 280, fill: 160 };
export function fillIn(text: string, lang: Lang, { now, range }: Stats) {
  const t = wordsOf(lang); const n = numberOf(lang);
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, id: string) => {
    const weekday = () => split(now, dimension('weekday'), measure('visitors')).sort((a, b) => b.value / b.data.days.length - a.value / a.data.days.length)[0];
    const top = () => split(now, dimension('machine'), measure('hours')).sort((a, b) => b.value - a.value)[0];
    const values: Record<string, () => string> = {
      from: () => dateOf(lang, range.from), to: () => dateOf(lang, range.to), open_days: () => String(now.days.length), busiest_day: () => t(weekday()?.name ?? '–'), busiest_day_visits: () => { const day = weekday(); return day ? String(Math.round(day.value / day.data.days.length)) : '–'; },
      top_machine: () => top()?.name ?? '–', top_machine_hours: () => n(measure('hours').format(top()?.value ?? 0)), no_printer_free: () => n(`${Math.round(printersAtOnce(now).noneFree)} %`),
    };
    if (values[id]) return values[id]();
    const what = measure(id); return what.id === id ? n(what.format(what.value(now))) : all;
  });
}
/** What a block says, as rows: the same for the page and for the file. */
export function rowsOf(block: Block, lang: Lang, stats: Stats): { title: string; head: string[]; rows: (string | number)[][] } | null {
  const t = wordsOf(lang); const { now, then } = stats; const versus = t(stats.compare === 'year' ? 'A year earlier' : 'The period before');
  const old = block.compare ? then : null;
  if (block.type === 'figures') return { title: '', head: ['', '', ...(old ? [versus] : [])], rows: block.measures.map((id) => [t(measure(id).label), measure(id).value(now), ...(old ? [measure(id).value(old)] : [])]) };
  if (block.type === 'table') { const [first] = block.measures; if (!first) return null; const dim = dimension(block.by); return { title: '', head: [dim.label, ...block.measures.map((id) => measure(id).label)].map(t), rows: split(now, dim, measure(first)).sort((a, b) => (dim.order ? 0 : b.value - a.value)).slice(0, block.limit).map((part) => [t(part.name), ...block.measures.map((id) => measure(id).value(part.data))]) }; }
  if (block.type === 'chart' || block.type === 'ranking') { const table = tableOf(block, answerOf(block, { ...stats, then: old }), old, versus); return { title: block.text || sentence(block, t), head: table.head.map(t), rows: table.rows.map((row) => row.map((cell) => (typeof cell === 'string' ? t(cell) : cell))) }; }
  return null;
}

export function BlockView({ block, doc }: { block: Block; doc: Doc }) {
  const stats = useStats(); const { now, then, range } = stats; const { lang } = doc; const t = wordsOf(lang); const n = numberOf(lang);
  const versus = then && block.compare ? t(stats.compare === 'year' ? 'A year earlier' : 'The period before') : undefined;
  if (block.type === 'title') return <header className="rp-title"><img src={logo} alt="" /><div><h2>{fillIn(block.text, lang, stats)}</h2><p>{dateOf(lang, range.from)} {lang === 'de' ? 'bis' : 'to'} {dateOf(lang, range.to)}</p></div></header>;
  if (block.type === 'heading') return <h3 className="rp-heading">{fillIn(block.text, lang, stats)}</h3>;
  if (block.type === 'text') return <p className="rp-text">{fillIn(block.text, lang, stats) || (lang === 'de' ? 'Text' : 'Text')}</p>;
  if (block.type === 'divider') return <hr className="rp-line" />;
  if (block.type === 'break') return null;
  if (block.type === 'figures') return <dl className="rp-figures" style={{ gridTemplateColumns: `repeat(${Math.min(block.measures.length || 1, block.width < 1 ? 2 : 3)}, minmax(0, 1fr))` }}>{block.measures.map((id) => { const what = measure(id); const value = what.value(now); const move = versus ? change(what, value, what.value(then!)) : null; return <div key={id}><dt>{t(what.label)}</dt><dd>{n(what.format(value))}</dd>{move && <dd className="rp-small">{n(t(move.text))}</dd>}</div>; })}</dl>;
  if (block.type === 'table') { const table = rowsOf(block, lang, stats); return table && <table className="rp-table"><thead><tr>{table.head.map((name) => <th key={name}>{name}</th>)}</tr></thead><tbody>{table.rows.map((row) => <tr key={row[0]}>{row.map((cell, index) => <td key={index}>{typeof cell === 'number' ? n(measure(block.measures[index - 1]).format(cell)) : cell}</td>)}</tr>)}</tbody></table>; }
  const title = block.text || sentence(block, t); const what = measure(block.measure); const format = (value: number) => n(what.format(value));
  if (block.type === 'ranking') {
    const dim = dimension(block.by); const parts = split(now, dim, what).sort((a, b) => (dim.order ? 0 : b.value - a.value)).slice(0, block.limit); const top = Math.max(1e-9, ...parts.map((part) => part.value));
    return <section className="rp-chart"><h4>{title}</h4><ul className="rp-rank">{parts.map((part) => <li key={part.key}><span>{t(part.name)}</span><strong>{format(part.value)}</strong><i><b style={{ width: `${Math.max(0, part.value / top) * 100}%` }} /></i></li>)}</ul></section>;
  }
  const answer = answerOf(block, { ...stats, then: versus ? then : null });
  return (
    <section className={block.size === 'fill' ? 'rp-chart rp-chart--fill' : 'rp-chart'}><h4>{title}</h4>
      {(answer.dim || answer.before) && <Legend items={answer.series.map((item) => t(item.name))} before={answer.before ? versus : undefined} />}
      <Columns label={title} labels={answer.axis.map((item) => t(item.label))} series={answer.series.map((item) => ({ ...item, name: t(item.name) }))} lines={Boolean(answer.dim && what.rate)} format={format} compare={answer.before ?? undefined} closed={answer.axis.map((item) => item.closed && t(item.closed))} height={block.size === 'fill' ? undefined : HEIGHT[block.size]} />
    </section>
  );
}
